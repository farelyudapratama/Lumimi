//! Smoke opsional dengan runtime aktual; graph Identity sintetis, tanpa model user.
use ort::{session::Session, value::Tensor};
#[test]
#[ignore = "memerlukan ONNX Runtime 1.22.0 resmi dari setup:ort"]
fn cpu_identity() {
    let lib = std::env::var_os("LUMIMI_TEST_ORT_LIBRARY").expect("LUMIMI_TEST_ORT_LIBRARY");
    live2d_engine::tts::init_runtime(std::path::Path::new(&lib)).unwrap();
    // ModelProto ir_version=8, opset=13, graph Identity X -> Y, tensor f32[1].
    fn field(n: u8, bytes: &[u8]) -> Vec<u8> {
        assert!(bytes.len() < 128);
        [vec![(n << 3) | 2, bytes.len() as u8], bytes.to_vec()].concat()
    }
    fn value(name: &[u8]) -> Vec<u8> {
        let shape = field(1, &[8, 1]);
        let tensor = [vec![8, 1], field(2, &shape)].concat();
        [field(1, name), field(2, &field(1, &tensor))].concat()
    }
    let node = [field(1,b"X"), field(2,b"Y"), field(4,b"Identity")].concat();
    let graph = [field(1,&node), field(2,b"identity"), field(11,&value(b"X")), field(12,&value(b"Y"))].concat();
    let model = [vec![8,8], field(7,&graph), field(8,&[16,13])].concat();
    let mut session = Session::builder().unwrap().commit_from_memory(&model).unwrap();
    let outputs = session.run(ort::inputs![Tensor::from_array(([1usize], vec![42.0f32])).unwrap()]).unwrap();
    let (_, data) = outputs[0].try_extract_tensor::<f32>().unwrap();
    assert_eq!(data, &[42.0]);
}
