use std::path::Path;

pub fn image_dimensions(img: &image::DynamicImage) -> (u32, u32) {
    (img.width(), img.height())
}

pub fn scale_down(img: &image::DynamicImage, factor: f64) -> image::DynamicImage {
    let new_w = (img.width() as f64 * factor) as u32;
    let new_h = (img.height() as f64 * factor) as u32;
    img.resize(new_w.max(1), new_h.max(1), image::imageops::FilterType::Lanczos3)
}