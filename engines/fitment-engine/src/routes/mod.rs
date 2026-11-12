use axum::{routing::get, Router};

use crate::AppState;

pub mod category;
pub mod fitment;
pub mod part;
pub mod search;
pub mod vehicle;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/vehicles/:id", get(vehicle::get_vehicle))
        .route("/vehicles/vin/:vin", get(vehicle::get_by_vin))
        .route("/parts/:part_number", get(part::get_part))
        .route("/parts/:part_number/vehicles", get(part::get_compatible_vehicles))
        .route("/fitment/vehicle/:vehicle_id/parts", get(fitment::get_parts_for_vehicle))
        .route("/fitment/verify", get(fitment::verify_fitment))
        .route("/search", get(search::search))
        .route("/categories", get(category::list_categories))
}
