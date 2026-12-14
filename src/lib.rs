//! ocrkit 的 Rust 扩展：推理服务生命周期、文档处理、文件校验与配置。
//! TSX 通过 `Engine` 类调用，声明由 nsh check 生成到 `.nsh/types`。
//! 推理服务 `OcrService` 不是 Send 类型，由一条专用工作线程持有，
//! 其余操作通过通道把请求发送到工作线程并等待回执。

use dockit_ocr::pipeline::write_pdf_output;
use dockit_ocr::{OcrService, OcrServiceConfig, PdfOutput};
use nsh_core::prelude::*;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Mutex, OnceLock};

/// 应用快照：模型状态与界面配置，由 Rust 持有，TSX 通过监听器镜像。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct Snapshot {
    /// 模型是否已经加载。
    pub loaded: bool,
    /// 是否有加载、卸载或推理操作正在执行。
    pub busy: bool,
    /// MLX 占用字节数（活动内存与缓存之和）。
    pub gpu_bytes: f64,
    /// 当前任务完成比例，0.0 表示未知或空闲。
    pub progress: f64,
    /// 当前主题名。
    pub theme: String,
    /// 左栏宽度，单位 points。
    pub sidebar_width: f64,
    /// Tasks 区占左栏高度的比例，范围 0.3 至 0.7。
    pub split_ratio: f64,
}

impl Default for Snapshot {
    fn default() -> Self {
        Snapshot {
            loaded: false,
            busy: false,
            gpu_bytes: 0.0,
            progress: 0.0,
            theme: "morganite".to_owned(),
            sidebar_width: 280.0,
            split_ratio: 0.55,
        }
    }
}

/// 单次推理的结果：Markdown 文件路径与全文。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct ProcessResult {
    /// 生成的 Markdown 文件路径。
    pub markdown_path: String,
    /// Markdown 全文。
    pub markdown: String,
}

/// 图片文件的尺寸信息。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct ImageInfo {
    /// 图片宽度，单位像素。
    pub width: f64,
    /// 图片高度，单位像素。
    pub height: f64,
}

/// 输出根目录中已有的一次处理结果，供首次启动时恢复历史记录。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct OutputStub {
    /// 输出目录路径。
    pub dir: String,
    /// Markdown 文件路径。
    pub markdown_path: String,
    /// Markdown 文件名（不含扩展名）。
    pub stem: String,
    /// Markdown 修改时间（Unix 秒），用于排序。
    pub modified: f64,
}

struct Config {
    theme: String,
    sidebar_width: f64,
    split_ratio: f64,
}

enum WorkerCmd {
    Load(mpsc::Sender<(Result<(), String>, bool, f64)>),
    Unload(mpsc::Sender<(Result<(), String>, bool, f64)>),
    ProcessFile {
        path: String,
        out_dir: String,
        reply: mpsc::Sender<(Result<ProcessResult, String>, bool, f64)>,
    },
    ProcessBytes {
        bytes: Vec<u8>,
        name: String,
        out_dir: String,
        reply: mpsc::Sender<(Result<ProcessResult, String>, bool, f64)>,
    },
}

static WORKER: OnceLock<mpsc::Sender<WorkerCmd>> = OnceLock::new();
static SNAPSHOT: Mutex<Option<Snapshot>> = Mutex::new(None);
static CONFIG: Mutex<Option<Config>> = Mutex::new(None);

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/"))
}

fn app_support_dir() -> PathBuf {
    home_dir().join("Library/Application Support/OcrKit")
}

fn config_path() -> PathBuf {
    app_support_dir().join("config.json")
}

fn tasks_path() -> PathBuf {
    app_support_dir().join("tasks.json")
}

/// 检查点目录：优先使用安装同步目录，其次查找仓库根目录的 Checkpoints。
fn checkpoints_dir() -> PathBuf {
    let installed = app_support_dir().join("Checkpoints");
    let marker = "PaddleOCR-VL-1.8-8bit-MLX/model.safetensors";
    if installed.join(marker).is_file() {
        return installed;
    }
    let mut starts: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        starts.push(exe);
    }
    if let Ok(cwd) = std::env::current_dir() {
        starts.push(cwd);
    }
    for start in &starts {
        let mut dir = start.parent();
        for _ in 0..10 {
            let Some(parent) = dir else { break };
            let candidate = parent.join("Checkpoints");
            if candidate.join(marker).is_file() {
                return candidate;
            }
            dir = parent.parent();
        }
    }
    installed
}

fn service_config() -> OcrServiceConfig {
    let root = checkpoints_dir();
    OcrServiceConfig::new(
        root.join("PaddleOCR-VL-1.8-8bit-MLX"),
        root.join("PP-DocLayoutV4-MLX"),
        root.join("doc_postprocess_models"),
    )
}

fn outputs_root() -> PathBuf {
    home_dir().join("Documents/ocrkit")
}

fn load_config() -> Config {
    if let Ok(text) = std::fs::read_to_string(config_path()) {
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) {
            let theme = value
                .get("theme")
                .and_then(|v| v.as_str())
                .unwrap_or("morganite")
                .to_owned();
            let sidebar_width = value
                .get("sidebar_width")
                .and_then(|v| v.as_f64())
                .unwrap_or(280.0)
                .clamp(240.0, 420.0);
            let split_ratio = value
                .get("split_ratio")
                .and_then(|v| v.as_f64())
                .unwrap_or(0.55)
                .clamp(0.3, 0.7);
            return Config {
                theme,
                sidebar_width,
                split_ratio,
            };
        }
    }
    Config {
        theme: "morganite".to_owned(),
        sidebar_width: 280.0,
        split_ratio: 0.55,
    }
}

fn with_config<R>(f: impl FnOnce(&mut Config) -> R) -> R {
    let mut guard = CONFIG.lock().expect("config mutex");
    if guard.is_none() {
        *guard = Some(load_config());
    }
    f(guard.as_mut().unwrap())
}

fn save_config(config: &Config) {
    let dir = app_support_dir();
    let _ = std::fs::create_dir_all(&dir);
    let text = serde_json::json!({
        "theme": config.theme,
        "sidebar_width": config.sidebar_width,
        "split_ratio": config.split_ratio,
    })
    .to_string();
    let _ = std::fs::write(config_path(), text);
}

fn snapshot_now() -> Snapshot {
    let mut guard = SNAPSHOT.lock().expect("snapshot mutex");
    if guard.is_none() {
        let config = with_config(|c| Config {
            theme: c.theme.clone(),
            sidebar_width: c.sidebar_width,
            split_ratio: c.split_ratio,
        });
        *guard = Some(Snapshot {
            theme: config.theme,
            sidebar_width: config.sidebar_width,
            split_ratio: config.split_ratio,
            ..Snapshot::default()
        });
    }
    guard.clone().unwrap()
}

fn update_snapshot(f: impl FnOnce(&mut Snapshot)) -> Snapshot {
    let mut guard = SNAPSHOT.lock().expect("snapshot mutex");
    if guard.is_none() {
        drop(guard);
        let _ = snapshot_now();
        guard = SNAPSHOT.lock().expect("snapshot mutex");
    }
    let snapshot = guard.as_mut().unwrap();
    f(snapshot);
    snapshot.clone()
}

fn worker_tx() -> mpsc::Sender<WorkerCmd> {
    WORKER
        .get_or_init(|| {
            let (tx, rx) = mpsc::channel::<WorkerCmd>();
            std::thread::spawn(move || {
                let mut service: Option<OcrService> = None;
                while let Ok(cmd) = rx.recv() {
                    match cmd {
                        WorkerCmd::Load(reply) => {
                            let result = (|| -> Result<(), String> {
                                if service.is_none() {
                                    service = Some(OcrService::new(service_config()));
                                }
                                service
                                    .as_mut()
                                    .unwrap()
                                    .load()
                                    .map_err(|e| format!("加载模型失败：{e:#}"))
                            })();
                            let _ = reply.send((
                                result,
                                service.is_some(),
                                gpu_of(&service),
                            ));
                        }
                        WorkerCmd::Unload(reply) => {
                            if let Some(mut svc) = service.take() {
                                svc.unload();
                            }
                            let _ = reply.send((Ok(()), false, 0.0));
                        }
                        WorkerCmd::ProcessFile {
                            path,
                            out_dir,
                            reply,
                        } => {
                            update_snapshot(|s| s.progress = 0.0);
                            let result = process_file_on(&mut service, &path, &out_dir);
                            update_snapshot(|s| s.progress = 0.0);
                            let _ = reply.send((
                                result,
                                service.is_some(),
                                gpu_of(&service),
                            ));
                        }
                        WorkerCmd::ProcessBytes {
                            bytes,
                            name,
                            out_dir,
                            reply,
                        } => {
                            update_snapshot(|s| s.progress = 0.0);
                            let result =
                                process_bytes_on(&mut service, &bytes, &name, &out_dir);
                            update_snapshot(|s| s.progress = 0.0);
                            let _ = reply.send((
                                result,
                                service.is_some(),
                                gpu_of(&service),
                            ));
                        }
                    }
                }
            });
            tx
        })
        .clone()
}

fn gpu_of(service: &Option<OcrService>) -> f64 {
    match service {
        Some(svc) => {
            let stats = svc.memory_stats();
            (stats.mlx_active_bytes + stats.mlx_cache_bytes) as f64
        }
        None => 0.0,
    }
}

fn write_output(
    output: &PdfOutput,
    out_dir: &Path,
    stem: &str,
) -> Result<ProcessResult, String> {
    let path = write_pdf_output(output, out_dir, stem).map_err(|e| format!("{e:#}"))?;
    Ok(ProcessResult {
        markdown_path: path.to_string_lossy().into_owned(),
        markdown: output.markdown.clone(),
    })
}

fn process_file_on(
    service: &mut Option<OcrService>,
    path: &str,
    out_dir: &str,
) -> Result<ProcessResult, String> {
    let input = PathBuf::from(path);
    let stem = input
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "output".to_owned());
    let name = input
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let is_pdf = input
        .extension()
        .map(|e| e.eq_ignore_ascii_case("pdf"))
        .unwrap_or(false);
    let svc = service
        .as_mut()
        .ok_or_else(|| "模型尚未加载".to_owned())?;
    let mut progress_cb = |frac: f64| {
        update_snapshot(|s| s.progress = frac.clamp(0.0, 1.0));
    };
    let output = if is_pdf {
        svc.process_pdf_with_progress(&input, &mut progress_cb)
            .map_err(|e| format!("{e:#}"))?
    } else {
        let image = image::open(&input).map_err(|e| format!("读取图片失败：{e}"))?;
        svc.process_pages_with_progress(std::slice::from_ref(&image), &name, &mut progress_cb)
            .map_err(|e| format!("{e:#}"))?
    };
    write_output(&output, Path::new(out_dir), &stem)
}

fn process_bytes_on(
    service: &mut Option<OcrService>,
    bytes: &[u8],
    name: &str,
    out_dir: &str,
) -> Result<ProcessResult, String> {
    let image =
        image::load_from_memory(bytes).map_err(|e| format!("读取剪贴板图片失败：{e}"))?;
    let stem = Path::new(name)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "output".to_owned());
    let svc = service
        .as_mut()
        .ok_or_else(|| "模型尚未加载".to_owned())?;
    let mut progress_cb = |frac: f64| {
        update_snapshot(|s| s.progress = frac.clamp(0.0, 1.0));
    };
    let output = svc
        .process_pages_with_progress(std::slice::from_ref(&image), name, &mut progress_cb)
        .map_err(|e| format!("{e:#}"))?;
    write_output(&output, Path::new(out_dir), &stem)
}

/// 推理引擎：TSX 持有单个实例，通过监听器接收快照变化。
#[class]
pub struct Engine {
    listeners: Vec<Callback<Snapshot>>,
}

fn notify(listeners: &[Callback<Snapshot>]) {
    let snapshot = snapshot_now();
    for listener in listeners {
        listener.post(snapshot.clone());
    }
}

#[class]
impl Engine {
    /// 新建推理引擎。
    pub fn new() -> Self {
        Engine {
            listeners: Vec::new(),
        }
    }

    /// 当前快照。
    #[getter]
    pub fn snapshot(&self) -> Snapshot {
        snapshot_now()
    }

    /// 快照变化时通知 listener。
    pub fn on_change(&mut self, listener: Callback<Snapshot>) {
        self.listeners.push(listener);
    }

    /// 加载全部模型，在后台工作线程执行。
    pub async fn load_model(this: Instance<Self>) -> Result<(), String> {
        let listeners = this.with(|e| e.listeners.clone());
        notify_listeners(&listeners, |s| s.busy = true);
        let (tx, rx) = mpsc::channel();
        worker_tx()
            .send(WorkerCmd::Load(tx))
            .map_err(|e| e.to_string())?;
        let (result, loaded, gpu) = blocking(move || rx.recv())
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
        update_snapshot(|s| {
            s.busy = false;
            s.loaded = loaded;
            s.gpu_bytes = gpu;
        });
        notify_listeners(&listeners, |_| {});
        result
    }

    /// 卸载全部模型并释放资源，在后台工作线程执行。
    pub async fn unload_model(this: Instance<Self>) -> Result<(), String> {
        let listeners = this.with(|e| e.listeners.clone());
        notify_listeners(&listeners, |s| s.busy = true);
        let (tx, rx) = mpsc::channel();
        worker_tx()
            .send(WorkerCmd::Unload(tx))
            .map_err(|e| e.to_string())?;
        let (result, loaded, gpu) = blocking(move || rx.recv())
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
        update_snapshot(|s| {
            s.busy = false;
            s.loaded = loaded;
            s.gpu_bytes = gpu;
        });
        notify_listeners(&listeners, |_| {});
        result
    }

    /// 处理一个 PDF 或图片文件，输出写入 out_dir。
    pub async fn process_file(
        this: Instance<Self>,
        path: String,
        out_dir: String,
    ) -> Result<ProcessResult, String> {
        let listeners = this.with(|e| e.listeners.clone());
        notify_listeners(&listeners, |s| s.busy = true);
        let (tx, rx) = mpsc::channel();
        worker_tx()
            .send(WorkerCmd::ProcessFile {
                path,
                out_dir,
                reply: tx,
            })
            .map_err(|e| e.to_string())?;
        let (result, _loaded, gpu) = blocking(move || rx.recv())
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
        update_snapshot(|s| {
            s.busy = false;
            s.gpu_bytes = gpu;
        });
        notify_listeners(&listeners, |_| {});
        result
    }

    /// 处理剪贴板图片字节，输出写入 out_dir。
    pub async fn process_image_bytes(
        this: Instance<Self>,
        bytes: Vec<u8>,
        name: String,
        out_dir: String,
    ) -> Result<ProcessResult, String> {
        let listeners = this.with(|e| e.listeners.clone());
        notify_listeners(&listeners, |s| s.busy = true);
        let (tx, rx) = mpsc::channel();
        worker_tx()
            .send(WorkerCmd::ProcessBytes {
                bytes,
                name,
                out_dir,
                reply: tx,
            })
            .map_err(|e| e.to_string())?;
        let (result, _loaded, gpu) = blocking(move || rx.recv())
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
        update_snapshot(|s| {
            s.busy = false;
            s.gpu_bytes = gpu;
        });
        notify_listeners(&listeners, |_| {});
        result
    }

    /// PDF 页数，供拖入校验使用。
    /// 页数统计与 PDF 渲染共用推理库内部的 Pdfium 全局绑定，
    /// 本进程只能存在这一份绑定，本函数不得再自行初始化。
    pub async fn pdf_pages(path: String) -> Result<u32, String> {
        blocking(move || -> Result<u32, String> {
            let count = dockit_ocr::pdf_page_count(Path::new(&path))
                .map_err(|e| format!("读取 PDF 失败：{e:#}"))?;
            Ok(count as u32)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// 图片尺寸，校验图片可解码时使用。
    pub fn image_info(path: String) -> Result<ImageInfo, String> {
        let reader = image::ImageReader::open(&path)
            .map_err(|e| format!("{e}"))?
            .with_guessed_format()
            .map_err(|e| format!("{e}"))?;
        let (width, height) = reader
            .into_dimensions()
            .map_err(|e| format!("图片无法解码：{e}"))?;
        Ok(ImageInfo {
            width: width as f64,
            height: height as f64,
        })
    }

    /// 文件大小，单位字节。
    pub fn file_size(path: String) -> Result<f64, String> {
        let meta = std::fs::metadata(&path).map_err(|e| format!("{e}"))?;
        Ok(meta.len() as f64)
    }

    /// 删除一个任务输出目录。
    pub fn delete_output(path: String) -> Result<(), String> {
        if path.is_empty() || !Path::new(&path).exists() {
            return Ok(());
        }
        std::fs::remove_dir_all(&path).map_err(|e| format!("删除输出目录失败：{e}"))
    }

    /// 输出根目录路径。
    pub fn outputs_root(&self) -> String {
        outputs_root().to_string_lossy().into_owned()
    }

    /// 在 Finder 中显示指定路径（任务输出目录）。
    pub fn reveal_in_finder(&self, path: String) {
        if path.is_empty() {
            return;
        }
        let _ = std::process::Command::new("open")
            .arg("-R")
            .arg(&path)
            .spawn();
    }

    /// 读取持久化的任务记录文件，文件不存在时返回空字符串。
    pub fn load_tasks(&self) -> String {
        std::fs::read_to_string(tasks_path()).unwrap_or_default()
    }

    /// 写入持久化的任务记录文件。空字符串表示删除该文件。
    pub fn save_tasks(&self, json: String) -> Result<(), String> {
        let path = tasks_path();
        if json.is_empty() {
            if path.exists() {
                std::fs::remove_file(&path).map_err(|e| format!("{e}"))?;
            }
            return Ok(());
        }
        let dir = app_support_dir();
        std::fs::create_dir_all(&dir).map_err(|e| format!("{e}"))?;
        std::fs::write(path, json).map_err(|e| format!("{e}"))
    }

    /// 读取文本文件内容，已完成任务的 Markdown 全文在选中时懒加载。
    pub fn read_text(path: String) -> Result<String, String> {
        std::fs::read_to_string(&path).map_err(|e| format!("读取文件失败：{e}"))
    }

    /// 扫描输出根目录中已有的处理结果，按修改时间升序返回。
    pub fn existing_outputs(&self) -> Vec<OutputStub> {
        let root = outputs_root();
        let Ok(entries) = std::fs::read_dir(&root) else {
            return Vec::new();
        };
        let mut found = Vec::new();
        for entry in entries.flatten() {
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            let Ok(children) = std::fs::read_dir(&dir) else {
                continue;
            };
            for child in children.flatten() {
                let path = child.path();
                let is_md = path
                    .extension()
                    .map(|e| e == "md")
                    .unwrap_or(false)
                    && path.is_file();
                if !is_md {
                    continue;
                }
                let modified = child
                    .metadata()
                    .and_then(|m| m.modified())
                    .map(|t| {
                        t.duration_since(std::time::UNIX_EPOCH)
                            .map(|d| d.as_secs_f64())
                            .unwrap_or(0.0)
                    })
                    .unwrap_or(0.0);
                found.push(OutputStub {
                    stem: path
                        .file_stem()
                        .map(|s| s.to_string_lossy().into_owned())
                        .unwrap_or_default(),
                    dir: dir.to_string_lossy().into_owned(),
                    markdown_path: path.to_string_lossy().into_owned(),
                    modified,
                });
            }
        }
        found.sort_by(|a, b| {
            a.modified
                .partial_cmp(&b.modified)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        found
    }

    /// 设置主题并写入配置文件。
    pub fn set_theme(&mut self, name: String) {
        let listeners = self.listeners.clone();
        with_config(|c| {
            c.theme = name.clone();
            save_config(c);
        });
        update_snapshot(|s| s.theme = name);
        notify(&listeners);
    }

    /// 设置左栏宽度并写入配置文件。
    pub fn set_sidebar_width(&mut self, width: f64) {
        let listeners = self.listeners.clone();
        let width = width.clamp(240.0, 420.0);
        with_config(|c| {
            c.sidebar_width = width;
            save_config(c);
        });
        update_snapshot(|s| s.sidebar_width = width);
        notify(&listeners);
    }

    /// 设置分界比例并写入配置文件。
    pub fn set_split_ratio(&mut self, ratio: f64) {
        let listeners = self.listeners.clone();
        let ratio = ratio.clamp(0.3, 0.7);
        with_config(|c| {
            c.split_ratio = ratio;
            save_config(c);
        });
        update_snapshot(|s| s.split_ratio = ratio);
        notify(&listeners);
    }
}

fn notify_listeners(
    listeners: &[Callback<Snapshot>],
    f: impl FnOnce(&mut Snapshot),
) {
    update_snapshot(f);
    notify(listeners);
}

/// ocrkit 的 Rust 扩展入口。
#[native_module("ocrkit/native")]
fn native(registry: &mut Registry) {
    registry.class::<Engine>();
}
