//! Inferensi keputusan Laya multilingual (graf tunggal onnx-community).
use ort::{session::Session, value::Tensor};
use serde_json::{json, Value};
use std::path::Path;
use tokenizers::Tokenizer;

pub struct Laya {
    tokenizer: Tokenizer,
    model: Session,
}

fn options(q: &Value) -> Result<(i64, Vec<(String, String)>), String> {
    let criteria = &q["criteria"];
    let (kind, labels): (_, Vec<_>) = match q["type"].as_str() {
        Some("choice") => (
            0,
            criteria
                .as_object()
                .ok_or("Pilihan tidak valid")?
                .iter()
                .map(|(k, v)| {
                    let text = match v.as_str() {
                        Some(s) if !s.is_empty() => format!("{k}: {s}"),
                        _ => k.clone(),
                    };
                    (k.clone(), text)
                })
                .collect(),
        ),
        Some("score") => (
            1,
            criteria
                .as_array()
                .ok_or("Skala tidak valid")?
                .iter()
                .enumerate()
                .map(|(i, v)| {
                    (
                        i.to_string(),
                        format!("level {i}: {}", v.as_str().unwrap_or_default()),
                    )
                })
                .collect(),
        ),
        Some("noul") => (
            2,
            [
                ("false", "no, the statement does not hold"),
                ("true", "yes, the statement holds"),
            ]
            .into_iter()
            .map(|(k, desc)| {
                (
                    k.into(),
                    format!("{k}: {}", criteria[k].as_str().unwrap_or(desc)),
                )
            })
            .collect(),
        ),
        _ => return Err("Tipe pertanyaan Laya tidak dikenal".into()),
    };
    if labels.is_empty() || labels.len() > 48 {
        return Err("Jumlah pilihan Laya di luar batas".into());
    }
    Ok((kind, labels))
}

fn answer(kind: i64, labels: &[(String, String)], logits: &[f32]) -> Result<Value, String> {
    if logits.len() != labels.len() || logits.iter().any(|x| !x.is_finite()) {
        return Err("Logit Laya tidak valid".into());
    }
    let (best, max) = logits
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))
        .ok_or("Logit kosong")?;
    let total: f32 = logits.iter().map(|x| (x - max).exp()).sum();
    let confidence = 1.0 / total;
    Ok(match kind {
        0 => json!({"choice":labels[best].0,"confidence":confidence}),
        1 => {
            json!({"score":logits.iter().enumerate().map(|(i,x)| i as f32*(x-max).exp()/total).sum::<f32>(),"confidence":confidence})
        }
        _ => json!({"noul":(logits[1]-max).exp()/total,"confidence":confidence}),
    })
}

impl Laya {
    pub fn load(dir: &Path) -> Result<Self, String> {
        let tokenizer =
            Tokenizer::from_file(dir.join("tokenizer.json")).map_err(|e| e.to_string())?;
        let model = Session::builder()
            .and_then(|b| b.with_intra_threads(2))
            .and_then(|b| b.commit_from_file(dir.join("model_fp16.onnx")))
            .map_err(|e| e.to_string())?;
        Ok(Self { tokenizer, model })
    }

    fn encode(&self, text: &str) -> Result<Vec<i64>, String> {
        let tokens = self
            .tokenizer
            .encode(text.replace("<mask>", " "), false)
            .map_err(|e| e.to_string())?;
        Ok(tokens.get_ids().iter().map(|&x| i64::from(x)).collect())
    }

    pub fn decide(&mut self, state: &Value, questions: &Value) -> Result<Value, String> {
        let state = state
            .as_str()
            .map(String::from)
            .unwrap_or_else(|| state.to_string());
        let questions = questions.as_object().ok_or("Pertanyaan Laya kosong")?;
        if state.len() > 65536 || questions.len() > 8 || json!(questions).to_string().len() > 65536
        {
            return Err("Masukan Laya terlalu besar".into());
        }
        let state = self.encode(&state)?;
        let mut answers = serde_json::Map::new();
        for (name, q) in questions {
            let (kind, labels) = options(q)?;
            let mut opts = Vec::new();
            for (_, label) in &labels {
                let mut tokens = self.encode(&format!(" {label}"))?;
                tokens.truncate(48);
                opts.push(tokens);
            }
            // Sisakan ruang instruksi di kepala urutan (256 token).
            let cost = |opts: &[Vec<i64>]| opts.iter().map(|o| o.len() + 1).sum::<usize>();
            if cost(&opts) > 240 {
                for tokens in &mut opts {
                    tokens.truncate(240 / labels.len() - 1);
                }
            }
            let head = format!(
                "{} question: {}",
                q["type"].as_str().unwrap_or_default(),
                q["instructions"].as_str().unwrap_or_default()
            );
            let mut ids = vec![2i64];
            ids.extend(self.encode(&head)?.into_iter().take(256 - cost(&opts)));
            ids.push(1);
            let mut markers = Vec::new();
            for opt in opts {
                markers.push(ids.len() as i64);
                ids.push(4);
                ids.extend(opt);
            }
            ids.push(1);
            ids.extend(state.iter().take(1023 - ids.len()));
            ids.push(1);
            let (n, k) = (ids.len(), markers.len());
            let result = (|| -> ort::Result<Vec<f32>> {
                let output = self.model.run(ort::inputs! {
                    "input_ids" => Tensor::from_array(([1,n],ids))?,
                    "attention_mask" => Tensor::from_array(([1,n],vec![1i64;n]))?,
                    "marker_pos" => Tensor::from_array(([1,k],markers))?,
                    "marker_mask" => Tensor::from_array(([1,k],vec![true;k]))?,
                    "qtype" => Tensor::from_array(([1],vec![kind]))?,
                })?;
                Ok(output["logits"].try_extract_tensor::<f32>()?.1.to_vec())
            })()
            .map_err(|e| e.to_string())?;
            answers.insert(name.clone(), answer(kind, &labels, &result)?);
        }
        Ok(json!({"model":"laya-multilingual","answers":answers}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pilihan_dan_skor() {
        let (kind, labels) =
            options(&json!({"type":"choice","criteria":{"a":null,"b":"dua"}})).unwrap();
        assert_eq!(answer(kind, &labels, &[-1., 3.]).unwrap()["choice"], "b");
        assert_eq!(answer(1, &labels, &[0., 0.]).unwrap()["score"], 0.5);
        assert!(answer(kind, &labels, &[f32::NAN, 0.]).is_err());
    }
    #[test]
    fn model_lokal_opsional() {
        let Some(root) = std::env::var_os("LUMIMI_LAYA_FIXTURE") else {
            return;
        };
        crate::tts::init_runtime(Path::new(&std::env::var_os("LUMIMI_LAYA_RUNTIME").unwrap()))
            .unwrap();
        let mut model = Laya::load(Path::new(&root)).unwrap();
        let q = json!({"route":{"type":"choice","instructions":"Topik utama pesan ini?","criteria":{"cuaca":"hujan dan suhu","musik":"lagu dan alat musik"}},
            "score":{"type":"score","instructions":"Seberapa deras hujannya?","criteria":["kering","gerimis","deras"]},
            "rain":{"type":"noul","instructions":"Apakah sedang hujan?"}});
        let value = model
            .decide(&json!("Hari ini hujan deras, jangan lupa bawa payung."), &q)
            .unwrap();
        eprintln!("{value}");
        assert_eq!(value["answers"]["route"]["choice"], "cuaca");
        assert!(value["answers"]["rain"]["noul"].as_f64().unwrap() > 0.5);
    }
}
