use axum::{Json, routing::post, Router};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
struct QuoteRequest {
    origin_city: String,
    dest_zip: String,
    weight_kg: f64,
    declared_value: f64,
    hts_code: String,
}

#[derive(Serialize)]
struct QuoteResponse {
    mx_leg: f64,
    border_fees: f64,
    customs_duty: f64,
    us_leg: f64,
    total: f64,
    prohibited: bool,
}

#[tokio::main]
async fn main() {
    let app = Router::new()
        .route("/calculate", post(calculate_shipping));

    let listener = tokio::net::TcpListener::bind("0.0.0.0:5004").await.unwrap();
    println!("🚚 Shipping Engine running on port 5004");
    axum::serve(listener, app).await.unwrap();
}

async fn calculate_shipping(Json(payload): Json<QuoteRequest>) -> Json<QuoteResponse> {
    // Business Logic for Cross-Border Logistics
    let mx_leg = 15.0; // Flat Tijuana handling for now
    let border_fees = 29.66; // MPF minimum
    
    // Duty Calculation (Standard HTS 2.5% example)
    let duty_rate = 0.025; 
    let customs_duty = payload.declared_value * duty_rate;
    
    // Prohibited check (e.g., Catalytic Converters 8421.39)
    let prohibited = payload.hts_code == "8421.39";

    let total = mx_leg + border_fees + customs_duty + 20.0; // 20.0 = US Domestic estimate

    Json(QuoteResponse {
        mx_leg,
        border_fees,
        customs_duty,
        us_leg: 20.0,
        total,
        prohibited,
    })
}
