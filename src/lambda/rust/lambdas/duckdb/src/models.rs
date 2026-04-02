use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct MatchStats {
    pub match_id: String,
    pub tournament: String,
    pub surface: String,
    pub player_name: String,
    pub opponent_name: String,
    pub sets_won: i32,
    pub sets_lost: i32,
    pub aces: i32,
    pub double_faults: i32,
    pub first_serve_pct: Option<f64>,
    pub match_date: chrono::NaiveDate,
    pub created_at: chrono::NaiveDateTime,
}
