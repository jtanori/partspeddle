use axum::{Json, routing::get, Router, extract::Path};
use serde::Serialize;

#[derive(Serialize)]
struct TrustScore {
    seller_id: String,
    score: i32,
    is_verified: bool,
    badge_type: String,
}

#[tokio::main]
async fn main() {
    let app = Router::new()
        .route("/score/:seller_id", get(get_seller_score));

    let listener = tokio::net::TcpListener::bind("0.0.0.0:5008").await.unwrap();
    println!("⚖️ Trust Engine (Rust) running on port 5008");
    axum::serve(listener, app).await.unwrap();
}

async fn get_seller_score(Path(seller_id): Path<String>) -> Json<TrustScore> {
    // In production, this pulls from SellerLogisticsMetric + Reviews
    // Logic:
    // +10 points per border scan
    // -50 points per open dispute
    // +100 points for "Verified Partner" (if scans > 10)
    
    let mock_score = 750;
    let mock_scans = 15;

    Json(TrustScore {
        seller_id,
        score: mock_score,
        is_verified: mock_scans > 10,
        badge_type: if mock_scans > 50 { "PLATINUM_YARD".into() } else { "VERIFIED_YARD".into() },
    })
}
