//! Agenda desktop. Semua mutasi, termasuk migrasi, berlangsung dalam transaksi.
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde_json::{json, Value};
use std::path::Path;
use std::time::Duration;

const SCHEMA: &str = "
CREATE TABLE agenda_item (
 id TEXT PRIMARY KEY, title TEXT NOT NULL CHECK(length(trim(title))>0),
 kind TEXT NOT NULL CHECK(kind IN ('note','reminder','focus','timer')),
 due_ms INTEGER, scheduled_ms INTEGER,
 recurrence TEXT NOT NULL CHECK(recurrence IN ('none','daily','weekdays','weekly')),
 local_time TEXT, state TEXT NOT NULL CHECK(state IN ('open','done')),
 created_ms INTEGER NOT NULL, updated_ms INTEGER NOT NULL, revision INTEGER NOT NULL
);
CREATE INDEX agenda_due ON agenda_item(state,due_ms);
CREATE TABLE agenda_completion (
 operation_id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES agenda_item(id) ON DELETE CASCADE,
 scheduled_ms INTEGER, completed_ms INTEGER NOT NULL, undone_ms INTEGER
);
CREATE INDEX completion_day ON agenda_completion(completed_ms);
CREATE TABLE agenda_import (legacy_id TEXT PRIMARY KEY, imported_ms INTEGER NOT NULL);
PRAGMA user_version=1;";

const V2: &str = "
ALTER TABLE agenda_item ADD COLUMN zone TEXT;
ALTER TABLE agenda_item ADD COLUMN days TEXT;
CREATE TABLE agenda_delivery (
 item_id TEXT PRIMARY KEY REFERENCES agenda_item(id) ON DELETE CASCADE,
 scheduled_ms INTEGER NOT NULL, due_ms INTEGER NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0
);
PRAGMA user_version=2;";

fn err(e: rusqlite::Error) -> String {
    e.to_string()
}
fn field<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or_default()
}
fn items(db: &Connection) -> Result<Vec<Value>, String> {
    let mut stmt = db.prepare("SELECT id,title,kind,a.due_ms,a.scheduled_ms,recurrence,local_time,state,created_ms,updated_ms,revision,zone,days,d.confirmed FROM agenda_item a LEFT JOIN agenda_delivery d ON d.item_id=a.id AND d.scheduled_ms=a.scheduled_ms AND d.due_ms=a.due_ms ORDER BY created_ms,id").map_err(err)?;
    let rows = stmt.query_map([], |r| Ok(json!({
        "id":r.get::<_,String>(0)?, "title":r.get::<_,String>(1)?,
        "kind":r.get::<_,String>(2)?, "due":r.get::<_,Option<i64>>(3)?,
        "scheduled":r.get::<_,Option<i64>>(4)?, "recurrence":r.get::<_,String>(5)?,
        "localTime":r.get::<_,Option<String>>(6)?, "state":r.get::<_,String>(7)?,
        "created":r.get::<_,i64>(8)?, "updated":r.get::<_,i64>(9)?, "revision":r.get::<_,i64>(10)?,
        "zone":r.get::<_,Option<String>>(11)?,
        "days":r.get::<_,Option<String>>(12)?.and_then(|s|serde_json::from_str::<Vec<u8>>(&s).ok()),
        "delivery":r.get::<_,Option<bool>>(13)?
    }))).map_err(err)?;
    rows.collect::<Result<_, _>>().map_err(err)
}

fn put(db: &Connection, v: &Value, now: i64, rev: i64) -> Result<(), String> {
    let id = field(v, "id");
    let title = field(v, "title").trim();
    let due = v["due"].as_i64();
    let time = v["localTime"].as_str();
    let kind = field(v, "kind");
    let recurrence = field(v, "recurrence");
    let zone = v["zone"].as_str();
    let days = v["days"].as_array();
    if (!v["zone"].is_null() && zone.is_none()) ||
        zone.is_some_and(|z| z.is_empty() || z.len()>100 || !z.bytes().all(|b| b.is_ascii_alphanumeric() || b"/_+-".contains(&b))) ||
        (!v["days"].is_null() && days.is_none()) ||
        days.is_some_and(|a| a.len()>7 || a.iter().enumerate().any(|(i,x)| x.as_u64().unwrap_or(7)>6 || a[..i].contains(x))) {
        return Err("Zona atau hari tidak sah".into());
    }
    if id.is_empty()
        || id.len() > 160
        || title.is_empty()
        || title.chars().count() > 2000
        || (!v["due"].is_null() && due.is_none())
        || (kind == "note") != due.is_none()
        || due.is_some_and(|ms| !(0..=253402300799999).contains(&ms))
        || (recurrence != "none"
            && (kind != "reminder"
                || chrono::NaiveTime::parse_from_str(time.unwrap_or(""), "%H:%M").is_err()))
    {
        return Err("Entri tidak valid".into());
    }
    if kind == "focus" && v["state"] == "open" && due.is_some_and(|d| d > now)
        && db.query_row("SELECT EXISTS(SELECT 1 FROM agenda_item WHERE kind='focus' AND state='open' AND due_ms>? AND id<>?)", params![now, id], |row| row.get::<_,bool>(0)).map_err(err)? {
        return Err("focus".into());
    }
    db.execute("INSERT INTO agenda_item VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET title=excluded.title,kind=excluded.kind,due_ms=excluded.due_ms,
        scheduled_ms=excluded.scheduled_ms,recurrence=excluded.recurrence,local_time=excluded.local_time,
        state=excluded.state,updated_ms=excluded.updated_ms,revision=excluded.revision,
        zone=excluded.zone,days=excluded.days",
        params![id,title,kind,due,v["scheduled"].as_i64().or(due),recurrence,time,field(v,"state"),
            v["created"].as_i64().unwrap_or(now),now,rev+1,zone,days.map(|_|v["days"].to_string())]).map_err(err)?;
    Ok(())
}

pub fn command(dir: &Path, cmd: &Value) -> Result<Value, String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut db = Connection::open(dir.join("daily.sqlite3")).map_err(err)?;
    db.busy_timeout(Duration::from_secs(4)).map_err(err)?;
    crate::storage::configure_db(&db).map_err(err)?;
    db.execute_batch("PRAGMA foreign_keys=ON").map_err(err)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(err)?;
    match tx
        .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
        .map_err(err)?
    {
        0 => { tx.execute_batch(SCHEMA).map_err(err)?; tx.execute_batch(V2).map_err(err)?; },
        1 => tx.execute_batch(V2).map_err(err)?,
        2 => (),
        _ => return Err("Versi database agenda lebih baru".into()),
    }
    let now = chrono::Utc::now().timestamp_millis();
    let mut imported = 0;
    let mut skipped = 0;
    let op = field(cmd, "op");
    match op {
        "claim" | "confirm" => {
            let id = field(cmd,"id");
            let due = cmd["due"].as_i64().ok_or("Tenggat tidak valid")?;
            let scheduled = cmd["scheduled"].as_i64().ok_or("Jadwal tidak valid")?;
            // Satu penulis SQLite memperoleh klaim. Setelah crash, klaim yang
            // belum diakui tetap terlihat agar pengguna memutuskan pengiriman ulang.
            let n = if op == "claim" {
                tx.execute("INSERT INTO agenda_delivery(item_id,scheduled_ms,due_ms)
                    SELECT id,scheduled_ms,due_ms FROM agenda_item WHERE id=?1 AND state='open'
                    AND scheduled_ms=?2 AND due_ms=?3 AND due_ms<=?4
                    ON CONFLICT(item_id) DO UPDATE SET scheduled_ms=excluded.scheduled_ms,
                    due_ms=excluded.due_ms,confirmed=0 WHERE agenda_delivery.due_ms<>excluded.due_ms
                    OR agenda_delivery.scheduled_ms<>excluded.scheduled_ms",
                    params![id,scheduled,due,now]).map_err(err)?
            } else {
                tx.execute("UPDATE agenda_delivery SET confirmed=1 WHERE item_id=? AND scheduled_ms=? AND due_ms=? AND confirmed=0",
                    params![id,scheduled,due]).map_err(err)?
            };
            tx.commit().map_err(err)?;
            return Ok(json!({"accepted":n==1}));
        }
        "list" => (),
        "import" => {
            let batch = cmd["items"].as_array().ok_or("Format impor salah")?;
            for v in batch {
                let id = field(v, "id");
                if tx
                    .execute(
                        "INSERT OR IGNORE INTO agenda_import VALUES(?,?)",
                        params![id, now],
                    )
                    .map_err(err)?
                    == 0
                {
                    skipped += 1;
                    continue;
                }
                if tx
                    .query_row("SELECT 1 FROM agenda_item WHERE id=?", [id], |_| Ok(()))
                    .optional()
                    .map_err(err)?
                    .is_some()
                {
                    skipped += 1;
                    continue;
                }
                put(&tx, v, now, 0)?;
                let (title, due): (String, Option<i64>) = tx
                    .query_row(
                        "SELECT title,due_ms FROM agenda_item WHERE id=?",
                        [id],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .map_err(err)?;
                if title != field(v, "title").trim() || due != v["due"].as_i64() {
                    return Err("Verifikasi impor gagal".into());
                }
                imported += 1;
            }
        }
        "clear" => {
            tx.execute("DELETE FROM agenda_item", []).map_err(err)?;
        }
        "save" | "done" | "undo" | "remove" => {
            let v = &cmd["item"];
            let id = field(v, "id");
            let key = field(cmd, "operation");
            let rev = tx
                .query_row("SELECT revision FROM agenda_item WHERE id=?", [id], |r| {
                    r.get::<_, i64>(0)
                })
                .optional()
                .map_err(err)?
                .unwrap_or(0);
            let duplicate = op == "done"
                && tx
                    .query_row(
                        "SELECT 1 FROM agenda_completion WHERE operation_id=? AND item_id=?",
                        params![key, id],
                        |_| Ok(()),
                    )
                    .optional()
                    .map_err(err)?
                    .is_some();
            if !duplicate {
                if v["revision"].as_i64() != Some(rev) || (rev == 0 && op != "save") {
                    return Err("conflict".into());
                }
                match op {
                    "remove" => {
                        tx.execute("DELETE FROM agenda_item WHERE id=?", [id])
                            .map_err(err)?;
                    }
                    _ => {
                        if op=="done" {
                            if key.is_empty(){return Err("ID operasi kosong".into());}
                            tx.execute("INSERT INTO agenda_completion SELECT ?,id,scheduled_ms,?,NULL FROM agenda_item WHERE id=?",params![key,now,id]).map_err(err)?;
                        } else if op=="undo" && tx.execute("UPDATE agenda_completion SET undone_ms=? WHERE operation_id=? AND item_id=? AND undone_ms IS NULL",params![now,key,id]).map_err(err)?!=1 {
                            return Err("conflict".into());
                        }
                        put(&tx, v, now, rev)?;
                    }
                }
            }
        }
        _ => return Err("Operasi agenda tidak dikenal".into()),
    }
    let rows = items(&tx)?;
    let events = {
        let mut q=tx.prepare("SELECT item_id,completed_ms FROM agenda_completion WHERE undone_ms IS NULL ORDER BY completed_ms DESC").map_err(err)?;
        let data = q
            .query_map([], |r| {
                Ok(json!({"id":r.get::<_,String>(0)?,"at":r.get::<_,i64>(1)?}))
            })
            .map_err(err)?;
        data.collect::<Result<Vec<Value>, _>>().map_err(err)?
    };
    tx.commit().map_err(err)?;
    if op != "list" {
        WAKE.notify_one();
    }
    Ok(json!({"items":rows,"events":events,"imported":imported,"skipped":skipped}))
}

static WAKE: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// Satu jam untuk semua jendela. Bangun berkala juga setelah sleep/perubahan jam.
pub async fn schedule(dir: std::path::PathBuf, notify: impl Fn()) {
    let mut last = None;
    loop {
        let path = dir.join("daily.sqlite3");
        let next=tokio::task::spawn_blocking(move || {
            let db=Connection::open_with_flags(path,rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
            let now=chrono::Utc::now().timestamp_millis();
            db.query_row("SELECT max(CASE WHEN due_ms<=?1 THEN due_ms END), min(CASE WHEN due_ms>?1 THEN due_ms END) FROM agenda_item WHERE state='open'",[now],
                |r|Ok((r.get::<_,Option<i64>>(0)?,r.get::<_,Option<i64>>(1)?))).ok()
        }).await.ok().flatten().unwrap_or_default();
        if last != next.0 {
            last = next.0;
            notify();
        }
        let ms = next
            .1
            .map(|x| {
                x.saturating_sub(chrono::Utc::now().timestamp_millis())
                    .clamp(50, 30000)
            })
            .unwrap_or(30000);
        tokio::select! { _=WAKE.notified()=>(), _=tokio::time::sleep(Duration::from_millis(ms as u64))=>() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migrasi_konflik_selesai_dan_hapus() {
        let dir = std::env::temp_dir().join(format!(
            "lumimi-agenda-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap()
        ));
        let run = |v| command(&dir, &v);
        let focus = json!({"title":"fokus","id":"f","kind":"focus","state":"open","recurrence":"none","due":chrono::Utc::now().timestamp_millis()+600000,"revision":0});
        let mut other = focus.clone();
        other["id"] = json!("g");
        assert!(run(json!({"op":"import","items":[focus,other]})).is_err());
        assert_eq!(run(json!({"op":"list"})).unwrap()["items"], json!([]));
        run(json!({"op":"save","item":focus})).unwrap();
        assert!(run(json!({"op":"save","item":other})).is_err());
        run(json!({"op":"clear"})).unwrap();
        let item = json!({"title":"kopi","id":"n","kind":"note","state":"open","recurrence":"none","due":null});
        assert!(run(json!({"op":"import","items":[item,{}]})).is_err());
        let import = json!({"op":"import","items":[item]});
        let mut saved = run(import.clone()).unwrap()["items"][0].clone();
        assert_eq!(saved["revision"], 1);
        assert_eq!(run(import.clone()).unwrap()["skipped"], 1);
        saved["state"] = json!("done");
        let done = json!({"op":"done","operation":"x","item":saved});
        run(done.clone()).unwrap();
        assert_eq!(run(done).unwrap()["events"].as_array().unwrap().len(), 1);
        assert!(run(json!({"op":"save","item":saved})).is_err());
        saved["revision"] = json!(2);
        saved["state"] = json!("open");
        assert_eq!(
            run(json!({"op":"undo","operation":"x","item":saved})).unwrap()["events"],
            json!([])
        );
        run(json!({"op":"clear"})).unwrap();
        assert_eq!(run(import).unwrap()["items"], json!([]));
        let db = Connection::open(dir.join("daily.sqlite3")).unwrap();
        db.execute_batch("PRAGMA user_version=3").unwrap();
        drop(db);
        assert!(run(json!({"op":"list"})).is_err());
        assert!(command(&dir.join("daily.sqlite3"), &json!({"op":"list"})).is_err());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn migrasi_v1_klaim_dua_jendela_restart_dan_tunda() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path();
        Connection::open(dir.join("daily.sqlite3")).unwrap().execute_batch(SCHEMA).unwrap();
        let item = json!({"id":"a","title":"rapat","kind":"reminder","due":1000,"scheduled":1000,
            "state":"open","recurrence":"weekly","localTime":"09:00","days":[1,3],"zone":"Asia/Jakarta","revision":0});
        command(dir,&json!({"op":"save","item":item})).unwrap();
        let mut claim = json!({"op":"claim","id":"a","scheduled":1000,"due":1000});
        std::thread::scope(|s| {
            let a = s.spawn(|| command(dir,&claim).unwrap()["accepted"].as_bool().unwrap());
            let b = s.spawn(|| command(dir,&claim).unwrap()["accepted"].as_bool().unwrap());
            assert_ne!(a.join().unwrap(),b.join().unwrap());
        });
        let mut row = command(dir,&json!({"op":"list"})).unwrap()["items"][0].clone();
        assert_eq!(row["delivery"],false);
        assert_eq!(row["zone"],"Asia/Jakarta");
        assert_eq!(row["days"],json!([1,3]));
        claim["op"]=json!("confirm");
        assert_eq!(command(dir,&claim).unwrap()["accepted"],true);
        claim["op"]=json!("claim");
        assert_eq!(command(dir,&claim).unwrap()["accepted"],false);
        row["due"]=json!(2000);
        command(dir,&json!({"op":"save","item":row})).unwrap();
        claim["due"]=json!(2000);
        assert_eq!(command(dir,&claim).unwrap()["accepted"],true);
    }
}
