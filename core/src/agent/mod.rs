//! Agent (assistant): memory, sessions, undo, tools, loop + permission gate + SSE.

pub mod assistant;
pub(crate) mod answer_stream;
pub mod bus;
pub mod discovery;
pub mod extensions;
pub mod memory;
pub mod motion_tools;
pub mod plan;
mod process_tree;
mod self_edit;
pub mod sessions;
pub mod store;
pub mod subagent;
pub mod tools;
#[path = "loop_.rs"]
pub mod loop_;
