//! Static site compiler. Run with cargo run --bin site.
use std::fmt::Write as _;
use std::{env, fs, io, path::PathBuf, process::Command};

const MODES: [(&str, &str, &str, &str); 4] = [
    (
        "plain",
        "Равнина",
        "Сухая местность · квадратная сетка",
        r#"<circle cx="27" cy="9" r="4"/><path d="M4 21h7l6-6 7 6h12M4 26h32M9 30h22"/>"#,
    ),
    (
        "river",
        "Излучина",
        "Одна река · мосты",
        r#"<path d="M24 3c0 7-14 5-14 12s18 5 18 14M15 3c-2 4-13 4-13 12 0 10 14 9 17 14M21 13h13m-13 5h13m-11-7v9m9-9v9"/>"#,
    ),
    (
        "delta",
        "Развилка рек",
        "Два русла · больше мостов",
        r#"<path d="M18 3v8c0 9-12 8-12 18M23 3v8c0 9 12 8 12 18M11 29c0-7 7-7 9-13 3 6 10 6 10 13M17 27l3-4 3 4"/>"#,
    ),
    (
        "hex",
        "Гексагональный регион",
        "Повороты до 60° · речная карта",
        r#"<path d="M20 2l8 5v9l-8 5-8-5V7zM12 16l-8 5v6l8 4 8-4v-6m8-5 8 5v6l-8 4-8-4"/>"#,
    ),
];
fn cards() -> String {
    let mut html = String::new();
    for (code, title, hint, svg) in MODES {
        writeln!(
            html,
            r#"   <button type="button" data-lg-scenario="{code}">
    <svg class="lg-mode-icon" viewBox="0 0 40 32" aria-hidden="true">{svg}</svg>
    <strong>{title}</strong><span>{hint}</span>
   </button>"#
        )
        .unwrap();
    }
    html
}
fn bundle(order: &str, separator: &str) -> io::Result<String> {
    let list = fs::read_to_string(order)?;
    let mut out = String::new();
    for path in list.lines().map(str::trim).filter(|s| !s.is_empty()) {
        if !out.is_empty() {
            out.push_str(separator)
        }
        out.push_str(&fs::read_to_string(path)?);
    }
    Ok(out)
}
fn encode(data: &[u8]) -> String {
    let alphabet = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let n = ((chunk[0] as u32) << 16)
            | ((chunk.get(1).copied().unwrap_or(0) as u32) << 8)
            | chunk.get(2).copied().unwrap_or(0) as u32;
        for i in 0..4 {
            out.push(if i > chunk.len() {
                '='
            } else {
                alphabet[(n >> (18 - 6 * i)) as usize & 63] as char
            });
        }
    }
    out
}
fn main() -> io::Result<()> {
    env::set_current_dir(env!("CARGO_MANIFEST_DIR"))?;
    let cargo = env::var_os("CARGO").unwrap_or_else(|| "cargo".into());
    let dir = PathBuf::from(env::var_os("CARGO_TARGET_DIR").unwrap_or_else(|| "target".into()));
    let status = Command::new(cargo)
        .args([
            "build",
            "--locked",
            "--lib",
            "--release",
            "--target",
            "wasm32-unknown-unknown",
            "--target-dir",
        ])
        .arg(&dir)
        .status()?;
    if !status.success() {
        return Err(io::Error::other("Не удалось собрать WebAssembly"));
    }
    let wasm = fs::read(dir.join("wasm32-unknown-unknown/release/locovizor.wasm"))?;
    assert_eq!(wasm.get(..4), Some(b"\0asm".as_slice()));
    let css = bundle("css/order.txt", "\n")?;
    let js = bundle("js/order.txt", "\n;\n")?;
    // Content version used only for cache invalidation.
    let hash = wasm
        .iter()
        .chain(css.as_bytes())
        .chain(js.as_bytes())
        .fold(0xcbf29ce484222325_u64, |h, b| {
            (h ^ *b as u64).wrapping_mul(0x100000001b3)
        });
    let version = format!("{hash:016x}");
    let page = fs::read_to_string("template.html")?
        .replace("@@SCENARIOS@@", &cards())
        .replace("@@INTRO@@", &fs::read_to_string("js/stand/intro.js")?);
    let boot = fs::read_to_string("js/boot.js")?.replace("__VERSION__", &version);
    let web = page
        .replace(
            "@@CSS@@",
            &format!(r#"<link rel="stylesheet" href="assets/ui.css?v={version}">"#),
        )
        .replace("@@APP@@", &format!("<script>{boot}</script>"));
    let local = fs::read_to_string("js/offline.js")?.replace("__WASM__", &encode(&wasm));
    let icon = encode(&fs::read("favicon.svg")?);
    let offline = page
        .replace("@@CSS@@", &format!("<style>{css}</style>"))
        .replace("@@APP@@", &format!("<script>{local}\n{js}</script>"))
        .replace(
            "./favicon.svg",
            &format!("data:image/svg+xml;base64,{icon}"),
        );
    fs::create_dir_all("assets")?;
    fs::write("assets/ui.css", css)?;
    fs::write("assets/app.js", js)?;
    fs::write("assets/local.js", local)?;
    fs::write("assets/locovizor.wasm", &wasm)?;
    fs::write("index.html", web)?;
    fs::write("LocoVizor_standalone.html", offline)?;
    println!("ЛокоВизор · {version} · {} байт WebAssembly", wasm.len());
    Ok(())
}
#[cfg(test)]
mod tests {
    #[test]
    fn offline_encoding() {
        assert_eq!(super::encode(b"a"), "YQ==");
        assert_eq!(super::encode(b"ab"), "YWI=");
        assert_eq!(super::encode(b"abc"), "YWJj");
    }
}
