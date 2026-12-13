use std::path::PathBuf;

fn main() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let lib_dir = manifest_dir.join("paddle-ocr-core-mac/lib");
    println!("cargo:rustc-link-search=native={}", lib_dir.display());
    println!("cargo:rustc-link-lib=static=pdfium");
    println!("cargo:rerun-if-changed={}", lib_dir.join("libpdfium.a").display());
}
