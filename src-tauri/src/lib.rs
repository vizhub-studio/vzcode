use std::io::{self, BufRead, IsTerminal};
#[cfg(windows)]
use tauri::Manager;
use tauri::{Url, WebviewUrl, WebviewWindowBuilder};

/// Passed by the CLI, which then writes the workspace address to stdin.
/// The address contains the access token, so never log it.
const SESSION_FLAG: &str = "--session-from-stdin";

/// Only the CLI's own server, on this computer, can be opened.
fn workspace_url(line: &str) -> Option<Url> {
  let url = Url::parse(line.trim()).ok()?;
  (url.scheme() == "http"
    && url.host_str() == Some("127.0.0.1")
    && url.username().is_empty()
    && url.password().is_none())
  .then_some(url)
}

/// The workspace to open, or `None` when started without the CLI.
fn read_session() -> Option<Url> {
  if !std::env::args().any(|arg| arg == SESSION_FLAG) {
    return None;
  }
  let stdin = io::stdin();
  let mut line = String::new();
  if !stdin.is_terminal() {
    let _ = stdin.lock().read_line(&mut line);
  }
  let url = workspace_url(&line);
  if url.is_none() {
    eprintln!("VZCode: No workspace address received. Start the app with vzcode . --desktop");
    std::process::exit(1);
  }
  url
}

fn window_title() -> String {
  std::env::current_dir()
    .ok()
    .and_then(|dir| Some(dir.file_name()?.to_string_lossy().into_owned()))
    .map_or("VZCode".into(), |name| format!("{name} - VZCode"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let session = read_session();

  // There are no commands and no capabilities, so nothing the window
  // loads can use native features. Keep it that way.
  tauri::Builder::default()
    .plugin(tauri_plugin_window_state::Builder::default().build())
    .setup(move |app| {
      let (url, title) = match &session {
        Some(url) => (WebviewUrl::External(url.clone()), window_title()),
        None => (WebviewUrl::default(), "VZCode".into()),
      };
      let builder = WebviewWindowBuilder::new(app, "main", url)
        .title(title)
        .inner_size(1200.0, 800.0)
        .min_inner_size(800.0, 600.0)
        // Let the editor handle dropped files, as it does in a browser.
        .disable_drag_drop_handler();

      // Windows opened at the same moment can fail to start when they
      // share a WebView2 profile. Browser storage is per port anyway.
      #[cfg(windows)]
      let builder = match session.as_ref().and_then(|url| url.port()) {
        Some(port) => {
          let profiles = app.path().app_local_data_dir()?.join("profiles");
          builder.data_directory(profiles.join(port.to_string()))
        }
        None => builder,
      };
      let window = builder.build()?;

      // create menu
      let reload_item = tauri::menu::MenuItemBuilder::new("Hard Reload")
        .id("hard_reload")
        .accelerator("Cmd+Shift+R")
        .build(app)?;

      let view_menu = tauri::menu::SubmenuBuilder::new(app, "View")
        .item(&reload_item)
        .build()?;

      let menu = tauri::menu::MenuBuilder::new(app)
        .item(&view_menu)
        .build()?;

      window.set_menu(menu)?;

      let webview = window.clone();
      window.on_menu_event(move |_, event| {
        if event.id() == "hard_reload" {
          let _ = webview.eval("window.location.reload()");
        }
      });

      if session.is_some() {
        // The pipe closes when the CLI stops, even if it was killed.
        let handle = app.handle().clone();
        std::thread::spawn(move || {
          let _ = io::copy(&mut io::stdin().lock(), &mut io::sink());
          handle.exit(0);
        });
      }

      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
  use super::workspace_url;

  #[test]
  fn opens_only_the_local_server() {
    assert!(workspace_url("http://127.0.0.1:3030/#vzcode-token=abc\n").is_some());
    for line in [
      "",
      "not a url",
      "https://127.0.0.1:3030/",
      "http://example.com/",
      "http://127.0.0.1.example.com/",
      "http://127.0.0.1@example.com/",
      "http://user@127.0.0.1:3030/",
      "file:///etc/passwd",
    ] {
      assert!(workspace_url(line).is_none(), "{line}");
    }
  }
}
