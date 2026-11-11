use axum::{
    extract::{Multipart, State},
    routing::post,
    Router,
};
use std::sync::Arc;
use image::{DynamicImage, ImageOutputFormat};
use std::io::Cursor;

struct AppState {
    s3_client: aws_sdk_s3::Client,
    bucket: String,
}

#[tokio::main]
async fn main() {
    let config = aws_config::load_from_env().await;
    let s3_client = aws_sdk_s3::Client::new(&config);
    
    let state = Arc::new(AppState {
        s3_client,
        bucket: std::env::var("S3_BUCKET").expect("S3_BUCKET must be set"),
    });

    let app = Router::new()
        .route("/upload", post(upload_image))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:5006").await.unwrap();
    println!("🖼️ Image Pipeline running on port 5006");
    axum::serve(listener, app).await.unwrap();
}

async fn upload_image(
    State(state): State<Arc<AppState>>,
    mut multipart: Multipart,
) -> Result<String, String> {
    while let Some(field) = multipart.next_field().await.unwrap() {
        let name = field.name().unwrap().to_string();
        let data = field.bytes().await.unwrap();

        if name == "image" {
            // High-speed processing
            let img = image::load_from_memory(&data).map_err(|e| e.to_string())?;
            
            // 1. Generate Thumbnail (300px width)
            let thumb = img.thumbnail(300, 300);
            let mut thumb_buf = Cursor::new(Vec::new());
            thumb.write_to(&mut thumb_buf, ImageOutputFormat::Jpeg(80)).unwrap();

            // 2. Upload to S3/R2 (pseudocode for brevity)
            // state.s3_client.put_object()...
            
            return Ok("Image Processed".to_string());
        }
    }
    Err("No image field".into())
}
