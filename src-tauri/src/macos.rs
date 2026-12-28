//! Native coordination for the single macOS workspace window.
use block2::RcBlock;
use objc2::runtime::{AnyObject, Imp, Sel};
use objc2::{ffi, sel, MainThreadMarker};
use objc2_app_kit::{
    NSApplication, NSApplicationTerminateReply as Reply, NSView, NSViewFrameDidChangeNotification,
    NSWindow, NSWindowButton, NSWindowDidExitFullScreenNotification, NSWindowStyleMask,
    NSWindowWillExitFullScreenNotification,
};
use objc2_foundation::{NSNotification, NSNotificationCenter, NSNotificationName};
use std::ptr::NonNull;
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C-unwind" fn should_terminate(_: &AnyObject, _: Sel, _: &NSApplication) -> Reply {
    if APP.get().is_some_and(super::request_quit) {
        // Keep the normal run loop responsive. The frontend calls quit_app
        // after flushing SaveQueue or receiving explicit discard consent.
        Reply::TerminateCancel
    } else {
        Reply::TerminateNow
    }
}

// Both the Quit menu item and Dock Quit call terminate: directly. Tao's
// applicationWillTerminate: notification is too late to drain WebView edits.
pub fn install_quit_handler(app: &AppHandle) -> Result<(), &'static str> {
    let main = MainThreadMarker::new().ok_or("AppKit setup requires the main thread")?;
    let application = NSApplication::sharedApplication(main);
    let delegate = application
        .delegate()
        .ok_or("Missing application delegate")?;
    let object: &AnyObject = (*delegate).as_ref();
    let class = object.class();
    let selector = sel!(applicationShouldTerminate:);
    // Keep Tao's delegate and all its lifecycle callbacks. Never replace a
    // handler if a future runtime implements this optional method itself.
    if class.instance_method(selector).is_some() {
        return Err("The runtime already handles applicationShouldTerminate:");
    }
    APP.set(app.clone())
        .map_err(|_| "Quit handler already installed")?;
    type Handler = extern "C-unwind" fn(&AnyObject, Sel, &NSApplication) -> Reply;
    // SAFETY: AppKit calls this delegate on the main thread with (self,
    // selector, application). NSApplicationTerminateReply is NSUInteger on
    // both supported 64-bit Mac architectures. The function lives forever.
    let added = unsafe {
        ffi::class_addMethod(
            std::ptr::from_ref(class).cast_mut(),
            selector,
            std::mem::transmute::<Handler, Imp>(should_terminate),
            c"Q@:@".as_ptr(),
        )
    };
    if !added.as_bool() {
        return Err("Could not install the application quit handler");
    }
    Ok(())
}

fn observe(
    name: &NSNotificationName,
    sender: &AnyObject,
    handler: impl Fn(&NSNotification) + Send + Sync + 'static,
) {
    let block = RcBlock::new(move |notification: NonNull<NSNotification>| {
        if MainThreadMarker::new().is_some() {
            // SAFETY: The notification is valid throughout this synchronous callback.
            handler(unsafe { notification.as_ref() });
        }
    });
    // SAFETY: The center retains the observer and copies the block. These
    // subscriptions live as long as the app's one main window (hidden on
    // close). No block captures a window or view, or borrows setup state.
    unsafe {
        let _ = NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
            Some(name),
            Some(sender),
            None,
            &block,
        );
    }
}

pub fn observe_titlebar(window: &WebviewWindow) -> tauri::Result<()> {
    // SAFETY: Called in setup on the main thread. Tauri owns the live
    // NSWindow, and AppKit exports these immutable notification names.
    let (native, will_exit, did_exit, frame_changed) = unsafe {
        (
            &*window.ns_window()?.cast::<NSWindow>(),
            NSWindowWillExitFullScreenNotification,
            NSWindowDidExitFullScreenNotification,
            NSViewFrameDidChangeNotification,
        )
    };
    for (name, leaving) in [(will_exit, true), (did_exit, false)] {
        observe(name, native, move |_| {
            if let Some(app) = APP.get() {
                let _ = app.emit("petal:fullscreen-exit", leaving);
            }
        });
    }

    let inset = window
        .config()
        .app
        .windows
        .iter()
        .find(|config| config.label == window.label())
        .and_then(|config| config.traffic_light_position.as_ref())
        .map(|position| position.x);
    let (Some(x), Some(close)) = (
        inset,
        native.standardWindowButton(NSWindowButton::CloseButton),
    ) else {
        return Ok(());
    };
    // AppKit can reset the controls to its default inset after a zoom or
    // sharing change without resizing the WebView. Let Wry reapply the
    // configured position on its next draw, outside the layout callback.
    close.setPostsFrameChangedNotifications(true);
    observe(frame_changed, &close, move |notification| {
        let Some(sender) = notification.object() else {
            return;
        };
        let Some(button) = sender.downcast_ref::<NSView>() else {
            return;
        };
        let Some(window) = button.window() else {
            return;
        };
        if (button.frame().origin.x - x).abs() >= 0.5
            && !window.styleMask().contains(NSWindowStyleMask::FullScreen)
        {
            if let Some(content) = window.contentView() {
                content.setNeedsDisplay(true);
            }
        }
    });
    Ok(())
}
