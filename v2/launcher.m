#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

extern BOOL GDHasKey(void);
extern NSString *GDReadKey(void);
extern BOOL GDEditKey(void);
extern BOOL GDForgetKey(void);

// Read just the first line, allowing only the helper's canonical loopback URL.
// Limit the line while reading, and never load an origin supplied by a different process.
static NSURL *ReadTableURL(NSFileHandle *output) {
    static const char prefix[] = "http://127.0.0.1:";
    const NSUInteger start = sizeof(prefix) - 1;
    unsigned char line[sizeof("http://127.0.0.1:65535/")];
    NSUInteger n = 0;
    while (n < sizeof(line)) {
        NSData *byte = [output readDataUpToLength:1 error:NULL];
        if (!byte.length) return nil;
        line[n] = *(const unsigned char *)byte.bytes;
        if (line[n] == '\n') break;
        n++;
    }
    if (n == sizeof(line) || n < start + 2 || memcmp(line, prefix, start) ||
        line[start] == '0' || line[n - 1] != '/') return nil;
    unsigned port = 0;
    for (NSUInteger i = start; i < n - 1; i++) {
        if (line[i] < '0' || line[i] > '9') return nil;
        port = port * 10 + (line[i] - '0');
    }
    if (port < 1 || port > 65535) return nil;
    return [NSURL URLWithString:[NSString stringWithFormat:@"http://127.0.0.1:%u/", port]];
}

// Only accept a whole command line from our bundled Node process. Drain
// unexpected diagnostics without treating the tail of a long line as a command.
static NSString *ReadKeyCommand(NSFileHandle *reader) {
    char line[8]; // GD:READ or GD:EDIT, plus a byte to detect overflow.
    NSUInteger n = 0;
    for (;;) {
        @autoreleasepool {
            NSData *byte = [reader readDataUpToLength:1 error:NULL];
            if (!byte.length) return nil;
            char c = *(const char *)byte.bytes;
            if (c == '\n') {
                if (n < sizeof(line)) {
                    NSString *command = [[NSString alloc] initWithBytes:line length:n encoding:NSASCIIStringEncoding];
                    if ([command isEqualToString:@"GD:HAS"] || [command isEqualToString:@"GD:EDIT"] ||
                        [command isEqualToString:@"GD:READ"]) return command;
                }
                n = 0;
            } else if (n < sizeof(line)) {
                line[n++] = c;
            }
        }
    }
}

@interface TableLauncher : NSObject <NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler>
@property(nonatomic,strong) NSWindow *window;
@property(nonatomic,strong) NSStackView *splash;
@property(nonatomic,strong) WKWebView *solo;
@property(nonatomic,strong) WKWebView *lobby;
@property(nonatomic,weak) WKWebView *activeView;
@property(nonatomic) CGFloat zoom;
@property(nonatomic) BOOL didHide;
@property(nonatomic) BOOL switching;
@property(nonatomic) BOOL quitting;
@property(nonatomic,strong) NSTask *core;
@property(nonatomic,strong) NSFileHandle *input;
@property(nonatomic,strong) dispatch_semaphore_t finished;
@property(nonatomic,strong) NSURL *table;
@property(nonatomic) BOOL stopping;
@property(nonatomic) BOOL managingKey;
@end

@implementation TableLauncher
- (void)stopCore {
    if (self.stopping) return;
    self.stopping = YES;
    // EOF is also delivered by the OS if the launcher itself disappears.
    [self.input closeAndReturnError:NULL];
    if (self.core.running &&
        dispatch_semaphore_wait(self.finished, dispatch_time(DISPATCH_TIME_NOW, 1500 * NSEC_PER_MSEC)) &&
        self.core.running) {
        [self.core terminate];
    }
}

- (void)alert:(NSString *)title detail:(NSString *)detail {
    NSAlert *alert = [NSAlert new];
    alert.messageText = title;
    alert.informativeText = detail;
    [alert addButtonWithTitle:@"好"];
    if (@available(macOS 14.0, *)) [NSApp activate];
    else [NSApp activateIgnoringOtherApps:YES];
    [alert runModal];
}

- (void)fail:(NSString *)message {
    if (self.stopping) return;
    [self stopCore];
    [self alert:@"掼蛋研习社无法继续运行" detail:message];
    [NSApp terminate:nil];
}

// The local server remains the authority for records, inference and LAN
// sharing. WebKit never receives the Keychain contents or a filesystem path.
- (BOOL)isLocalPage:(NSURL *)url {
    return self.table && [url.scheme isEqualToString:@"http"] &&
        [url.host isEqualToString:@"127.0.0.1"] && [url.port isEqual:self.table.port] &&
        !url.user && !url.password && !url.query &&
        [@[@"/", @"/solo", @"/online"] containsObject:url.path];
}

- (WKWebsiteDataStore *)websiteDataStore {
    return WKWebsiteDataStore.defaultDataStore;
}

- (WKWebView *)makeView {
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = [self websiteDataStore];
    // A hidden report must still receive the response and save it to disk.
    config.preferences.inactiveSchedulingPolicy = WKInactiveSchedulingPolicyThrottle;
    config.preferences.javaScriptCanOpenWindowsAutomatically = NO;
    [config.userContentController addScriptMessageHandler:self name:@"saveReplay"];
    WKWebView *view = [[WKWebView alloc] initWithFrame:self.window.contentView.bounds configuration:config];
    view.navigationDelegate = self;
    view.UIDelegate = self;
    view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    view.underPageBackgroundColor = self.window.backgroundColor;
    view.allowsBackForwardNavigationGestures = NO;
    view.pageZoom = self.zoom;
    view.hidden = YES;
    [self.window.contentView addSubview:view positioned:NSWindowBelow relativeTo:nil];
    return view;
}

- (void)createWindow {
    NSRect space = NSScreen.mainScreen.visibleFrame;
    NSRect bounds = NSMakeRect(0,0,MIN(1440, MAX(900, space.size.width-64)),
                                   MIN(960, MAX(610, space.size.height-80)));
    NSWindowStyleMask style = NSWindowStyleMaskTitled | NSWindowStyleMaskClosable |
                              NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable;
    NSWindow *window = [[NSWindow alloc] initWithContentRect:bounds styleMask:style
                                                    backing:NSBackingStoreBuffered defer:NO];
    self.window = window;
    window.delegate = self;
    window.title = @"掼蛋研习社";
    window.backgroundColor = [NSColor colorWithSRGBRed:247/255.0 green:245/255.0 blue:238/255.0 alpha:1];
    window.contentMinSize = NSMakeSize(860, 590);
    window.collectionBehavior = NSWindowCollectionBehaviorFullScreenPrimary;
    window.releasedWhenClosed = NO;
    window.restorable = NO;
    [window center];
    [window setFrameAutosaveName:@"StudyTable"];
    double zoom = [NSUserDefaults.standardUserDefaults doubleForKey:@"StudyZoom"];
    self.zoom = zoom>=0.8 && zoom<=1.5 ? zoom : 1;

    NSImageView *logo = [NSImageView imageViewWithImage:NSApp.applicationIconImage];
    logo.imageScaling = NSImageScaleProportionallyUpOrDown;
    [logo.widthAnchor constraintEqualToConstant:80].active = YES;
    [logo.heightAnchor constraintEqualToConstant:80].active = YES;
    NSTextField *title = [NSTextField labelWithString:@"掼蛋研习社"];
    title.font = [NSFont systemFontOfSize:21 weight:NSFontWeightSemibold];
    title.textColor = [NSColor colorWithSRGBRed:0.08 green:0.32 blue:0.26 alpha:1];
    NSTextField *caption = [NSTextField labelWithString:@"正在打开本机牌桌…"];
    caption.textColor = NSColor.secondaryLabelColor;
    NSProgressIndicator *progress = [NSProgressIndicator new];
    progress.style = NSProgressIndicatorStyleSpinning;
    progress.controlSize = NSControlSizeSmall;
    [progress startAnimation:nil];
    NSStackView *line = [NSStackView stackViewWithViews:@[progress,caption]];
    self.splash = [NSStackView stackViewWithViews:@[logo,title,line]];
    self.splash.orientation = NSUserInterfaceLayoutOrientationVertical;
    self.splash.alignment = NSLayoutAttributeCenterX;
    self.splash.spacing = 10;
    self.splash.translatesAutoresizingMaskIntoConstraints = NO;
    [window.contentView addSubview:self.splash];
    [self.splash.centerXAnchor constraintEqualToAnchor:window.contentView.centerXAnchor].active = YES;
    [self.splash.centerYAnchor constraintEqualToAnchor:window.contentView.centerYAnchor].active = YES;
    [self openTable:nil];
}

- (void)showView:(WKWebView *)view {
    self.activeView = view;
    self.solo.hidden = self.solo != view;
    self.lobby.hidden = self.lobby != view;
    [self.window makeFirstResponder:view];
}

- (void)openTable:(id)sender {
    if (self.stopping) return;
    if (self.window.miniaturized) [self.window deminiaturize:sender];
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activate];
    if (self.activeView == self.solo && self.table && self.didHide) {
        [self activateSolo:@"resume"];
    }
    self.didHide = NO;
}

- (BOOL)windowShouldClose:(NSWindow *)sender {
    if (sender != self.window) return YES;
    if (!sender.attachedSheet) {
        // Closing the window should not close a multiplayer room or cancel AI.
        if (self.activeView == self.solo)
            [self.solo evaluateJavaScript:@"window.GuandanDesktop?.suspend()" completionHandler:nil];
        self.didHide = YES;
        [sender orderOut:nil];
        [NSApp hide:nil];
    }
    return NO;
}

- (void)startTableAt:(NSURL *)url {
    self.table = url;
    self.solo = [self makeView];
    [self showView:self.solo];
    [self.solo loadRequest:[NSURLRequest requestWithURL:url]];
}

- (void)activateSolo:(NSString *)mode {
    [self showView:self.solo];
    [self.solo callAsyncJavaScript:@"return await window.GuandanDesktop?.switchMode(mode)"
                         arguments:@{@"mode":mode} inFrame:nil inContentWorld:WKContentWorld.pageWorld
                 completionHandler:^(id result, NSError *error) {
        if (!self.stopping && (error || ![result boolValue])) NSBeep();
    }];
}

- (void)selectMode:(NSString *)mode {
    if (self.switching || self.stopping || !self.solo || self.splash ||
        self.window.attachedSheet || self.managingKey) return;
    if (!self.window.visible || self.window.miniaturized) [self openTable:nil];
    if ([mode isEqualToString:@"online"]) {
        if (self.activeView == self.lobby) return;
        self.switching = YES;
        [self.solo evaluateJavaScript:@"(()=>{if(document.querySelector('dialog[open]')||!window.GuandanDesktop)return false;"
                                       "window.GuandanDesktop.suspend();return true})()"
                    completionHandler:^(id ok, NSError *error) {
            self.switching = NO;
            if (self.stopping) return;
            if (error || ![ok boolValue]) { NSBeep(); return; }
            BOOL fresh = !self.lobby;
            if (fresh) self.lobby = [self makeView];
            [self showView:self.lobby];
            if (fresh) {
                NSURL *url = [self.table URLByAppendingPathComponent:@"online"];
                [self.lobby loadRequest:[NSURLRequest requestWithURL:url]];
            } else {
                [self.lobby evaluateJavaScript:@"window.GuandanLobby?.resume()" completionHandler:nil];
            }
        }];
    } else if (self.activeView == self.lobby) {
        self.switching = YES;
        [self.lobby evaluateJavaScript:@"window.GuandanLobby?.canLeave()"
                     completionHandler:^(id ok, NSError *error) {
            self.switching = NO;
            if (self.stopping) return;
            if (!error && [ok boolValue]) [self activateSolo:mode];
            else NSBeep();
        }];
    } else {
        [self activateSolo:mode];
    }
}

// Only the local helper's exact port may supply a document. Never grant a
// navigation, popup or failed download access to an arbitrary remote page.
- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action
       decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSURL *url = action.request.URL;
    if (self.stopping || ![self isLocalPage:url] || action.shouldPerformDownload ||
        (action.targetFrame && !action.targetFrame.isMainFrame) ||
        ![action.request.HTTPMethod isEqualToString:@"GET"]) {
        decide(WKNavigationActionPolicyCancel);
        return;
    }
    BOOL online = [url.path isEqualToString:@"/online"];
    if ((view == self.lobby) == online) {
        decide(action.targetFrame ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
        return;
    }
    decide(WKNavigationActionPolicyCancel);
    if (!action.sourceFrame.isMainFrame || ![self isLocalPage:view.URL]) return;
    NSString *mode = online ? @"online" : (url.fragment.length ? url.fragment : @"table");
    if ([@[@"table",@"online",@"practice",@"library"] containsObject:mode] ||
        [mode hasPrefix:@"review/"] || [mode hasPrefix:@"practice/"])
        [self selectMode:mode];
}

- (void)webView:(WKWebView *)view didFinishNavigation:(WKNavigation *)navigation {
    if (view == self.solo) {
        [self.splash removeFromSuperview];
        self.splash = nil;
    }
    if (view == self.activeView) [self.window makeFirstResponder:view];
}

- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (self.stopping || error.code == NSURLErrorCancelled ||
        ([error.domain isEqualToString:@"WebKitErrorDomain"] && error.code == 102)) return;
    if (view == self.lobby) {
        [self.lobby.configuration.userContentController removeScriptMessageHandlerForName:@"saveReplay"];
        [self.lobby removeFromSuperview];
        self.lobby = nil;
        [self activateSolo:@"resume"];
        [self alert:@"联机大厅没有打开" detail:@"请稍后再试。"];
    } else {
        [self fail:@"无法连接本机牌桌，请重新打开掼蛋研习社。"];
    }
}

- (void)webView:(WKWebView *)view didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self webView:view didFailProvisionalNavigation:navigation withError:error];
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view {
    if (self.stopping || !self.core.running) return;
    NSURL *url = view == self.lobby ? [self.table URLByAppendingPathComponent:@"online"] : self.table;
    [view loadRequest:[NSURLRequest requestWithURL:url]];
}

// Import uses the existing JSON file input and the same record validator as
// the browser edition. No native path or arbitrary file contents enter JS.
- (void)webView:(WKWebView *)view runOpenPanelWithParameters:(WKOpenPanelParameters *)parameters
       initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))done {
    if (!frame.isMainFrame || ![self isLocalPage:view.URL] || self.activeView != view ||
        self.window.attachedSheet || self.stopping) { done(nil); return; }
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.allowedContentTypes = @[UTTypeJSON];
    panel.allowsMultipleSelection = NO;
    panel.canChooseDirectories = NO;
    panel.canChooseFiles = YES;
    panel.message = @"选择要导入的掼蛋牌谱";
    panel.prompt = @"导入";
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        done(response == NSModalResponseOK ? panel.URLs : nil);
    }];
}

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    WKWebView *view = message.webView;
    WKSecurityOrigin *origin = message.frameInfo.securityOrigin;
    if (self.stopping || self.window.attachedSheet || !self.window.visible || view != self.activeView ||
        ![message.name isEqualToString:@"saveReplay"] || !message.frameInfo.isMainFrame ||
        ![self isLocalPage:view.URL] || ![origin.host isEqualToString:self.table.host] ||
        ![origin.protocol isEqualToString:self.table.scheme] || origin.port != self.table.port.integerValue ||
        ![message.body isKindOfClass:NSString.class] || [message.body length] > 1000000) return;
    NSData *data = [message.body dataUsingEncoding:NSUTF8StringEncoding];
    id record = data.length <= 1000000 ? [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL] : nil;
    if (![record isKindOfClass:NSDictionary.class] || ![record[@"actions"] isKindOfClass:NSArray.class] ||
        ![record[@"initial"] isKindOfClass:NSArray.class]) return;
    NSString *key = record[@"id"];
    if (![key isKindOfClass:NSString.class] || key.length > 80 ||
        [key rangeOfString:@"^[A-Za-z0-9-]+$" options:NSRegularExpressionSearch].location == NSNotFound) key = @"replay";
    NSSavePanel *panel = [NSSavePanel savePanel];
    panel.allowedContentTypes = @[UTTypeJSON];
    panel.nameFieldStringValue = [NSString stringWithFormat:@"guandan-%@.json",key];
    panel.message = @"导出的牌谱包含四家手牌。";
    panel.prompt = @"导出";
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        if (response != NSModalResponseOK) return;
        NSError *error = nil;
        if (![data writeToURL:panel.URL options:NSDataWritingAtomic error:&error])
            [self alert:@"未能保存牌谱" detail:error.localizedDescription];
    }];
}

- (BOOL)manageKey:(BOOL)remove {
    if (self.managingKey || self.stopping) return NO;
    self.managingKey = YES;
    NSRunningApplication *caller = NSWorkspace.sharedWorkspace.frontmostApplication;
    BOOL changed = remove ? GDForgetKey() : GDEditKey();
    self.managingKey = NO;
    if (caller && ![caller isEqual:NSRunningApplication.currentApplication]) [caller activateWithOptions:0];
    return changed;
}

- (void)editKey:(id)sender { [self manageKey:NO]; }
- (void)forgetKey:(id)sender { [self manageKey:YES]; }

- (void)respond:(NSString *)command {
    if (self.stopping || !self.core.running) return;
    NSString *value;
    if ([command isEqualToString:@"GD:HAS"]) value = GDHasKey() ? @"YES" : @"NO";
    else if ([command isEqualToString:@"GD:EDIT"]) value = [self manageKey:NO] ? @"OK" : @"CANCEL";
    else if ([command isEqualToString:@"GD:READ"]) value = GDReadKey() ?: @"";
    else return;
    // Replies use only the anonymous stdin pipe. The key never enters argv,
    // process environment, a temporary file, the clipboard or a diagnostic.
    if (!self.stopping && self.core.running) {
        NSData *data = [[value stringByAppendingString:@"\n"] dataUsingEncoding:NSASCIIStringEncoding];
        [self.input writeData:data error:NULL];
    }
}

- (NSDictionary<NSString *, NSString *> *)environmentForCore:(NSURL *)core {
    return @{@"PATH": @"/usr/bin:/bin:/usr/sbin:/sbin", @"HOME": NSHomeDirectory(),
             @"TMPDIR": NSTemporaryDirectory(), @"LANG": @"en_US.UTF-8",
             @"GD_CORE": core.path, @"GD_NATIVE_KEYS": @"1"};
}

- (void)startCore {
    NSBundle *bundle = NSBundle.mainBundle;
    NSURL *folder = [bundle.resourceURL URLByAppendingPathComponent:@"v2" isDirectory:YES];
    NSURL *script = [folder URLByAppendingPathComponent:@"server.js"];
    NSURL *core = [bundle.resourceURL URLByAppendingPathComponent:@"Core/GuandanCore"];
    NSURL *node = [bundle.executableURL.URLByDeletingLastPathComponent URLByAppendingPathComponent:@"node"];
    NSFileManager *files = NSFileManager.defaultManager;
    if (![files isExecutableFileAtPath:node.path] || ![files isExecutableFileAtPath:core.path] ||
        ![files isReadableFileAtPath:script.path]) {
        [self fail:@"应用缺少启动文件。请重新解压完整的应用，再试一次。"];
        return;
    }
    NSTask *task = [NSTask new];
    task.executableURL = node;
    task.arguments = @[script.path, @"--app"];
    task.currentDirectoryURL = folder;
    task.environment = [self environmentForCore:core];
    NSPipe *input = [NSPipe pipe], *output = [NSPipe pipe];
    task.standardInput = input;
    task.standardOutput = output;
    task.standardError = NSFileHandle.fileHandleWithNullDevice;
    self.input = input.fileHandleForWriting;
    dispatch_semaphore_t finished = dispatch_semaphore_create(0);
    self.finished = finished;
    __weak TableLauncher *launcher = self;
    task.terminationHandler = ^(__unused NSTask *ended) {
        dispatch_semaphore_signal(finished);
        dispatch_async(dispatch_get_main_queue(), ^{
            [launcher fail:launcher.table ? @"本机牌桌已意外停止。请重新打开掼蛋研习社。" : @"本机牌桌未能启动。请检查旧版是否仍在运行，退出旧版后再试。"];
        });
    };
    if (![task launchAndReturnError:NULL]) {
        [self fail:@"无法启动随应用提供的牌桌。请重新解压完整的应用，再试一次。"];
        return;
    }
    self.core = task;
    NSFileHandle *reader = output.fileHandleForReading;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSURL *url = ReadTableURL(reader);
        dispatch_async(dispatch_get_main_queue(), ^{
            if (self.stopping) return;
            if (!url) {
                [self fail:@"无法启动本机牌桌。如旧版仍在运行，请先从菜单栏退出旧版，再打开新窗口。"];
                return;
            }
            [self startTableAt:url];
        });
        while (url) {
            @autoreleasepool {
                NSString *command = ReadKeyCommand(reader);
                if (!command) break;
                dispatch_sync(dispatch_get_main_queue(), ^{
                    @autoreleasepool { [self respond:command]; }
                });
            }
        }
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 45 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (!self.table) [self fail:@"等待本机牌桌启动超时。请稍后重新打开掼蛋研习社。"];
    });
}

- (NSMenu *)addMenu:(NSString *)title toBar:(NSMenu *)bar {
    NSMenuItem *item = [NSMenuItem new];
    item.title = title;
    [bar addItem:item];
    item.submenu = [[NSMenu alloc] initWithTitle:title];
    return item.submenu;
}

- (void)changeMode:(NSMenuItem *)sender {
    [self selectMode:sender.representedObject];
}

- (void)changeZoom:(NSMenuItem *)sender {
    self.zoom = sender.tag ? MIN(1.5,MAX(0.8,self.zoom + sender.tag / 10.0)) : 1;
    self.solo.pageZoom = self.zoom;
    self.lobby.pageZoom = self.zoom;
    [NSUserDefaults.standardUserDefaults setDouble:self.zoom forKey:@"StudyZoom"];
}

- (void)buildMenu {
    NSMenu *bar = [NSMenu new], *menu = [self addMenu:@"掼蛋研习社" toBar:bar];
    [menu addItemWithTitle:@"关于掼蛋研习社" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
    [menu addItem:[NSMenuItem separatorItem]];
    [menu addItemWithTitle:@"保存或更新 OpenAI API Key…" action:@selector(editKey:) keyEquivalent:@","].target = self;
    [menu addItemWithTitle:@"删除本机 API Key…" action:@selector(forgetKey:) keyEquivalent:@""].target = self;
    [menu addItem:[NSMenuItem separatorItem]];
    [menu addItemWithTitle:@"隐藏掼蛋研习社" action:@selector(hide:) keyEquivalent:@"h"];
    [menu addItemWithTitle:@"隐藏其他" action:@selector(hideOtherApplications:) keyEquivalent:@"h"].keyEquivalentModifierMask =
        NSEventModifierFlagOption | NSEventModifierFlagCommand;
    [menu addItemWithTitle:@"显示全部" action:@selector(unhideAllApplications:) keyEquivalent:@""];
    [menu addItem:[NSMenuItem separatorItem]];
    [menu addItemWithTitle:@"退出掼蛋研习社" action:@selector(terminate:) keyEquivalent:@"q"].target = NSApp;

    NSMenu *file = [self addMenu:@"文件" toBar:bar];
    [file addItemWithTitle:@"打开研习社窗口" action:@selector(openTable:) keyEquivalent:@"o"].target = self;
    NSMenuItem *importItem = [file addItemWithTitle:@"导入牌谱…" action:@selector(changeMode:) keyEquivalent:@"i"];
    importItem.target = self;
    importItem.representedObject = @"import";
    [file addItem:[NSMenuItem separatorItem]];
    [file addItemWithTitle:@"关闭窗口" action:@selector(performClose:) keyEquivalent:@"w"];

    NSMenu *edit = [self addMenu:@"编辑" toBar:bar];
    [edit addItemWithTitle:@"撤销" action:NSSelectorFromString(@"undo:") keyEquivalent:@"z"];
    [edit addItemWithTitle:@"重做" action:NSSelectorFromString(@"redo:") keyEquivalent:@"Z"];
    [edit addItem:[NSMenuItem separatorItem]];
    [edit addItemWithTitle:@"剪切" action:@selector(cut:) keyEquivalent:@"x"];
    [edit addItemWithTitle:@"复制" action:@selector(copy:) keyEquivalent:@"c"];
    [edit addItemWithTitle:@"粘贴" action:@selector(paste:) keyEquivalent:@"v"];
    [edit addItemWithTitle:@"全选" action:@selector(selectAll:) keyEquivalent:@"a"];

    NSMenu *view = [self addMenu:@"显示" toBar:bar];
    for (NSArray *row in @[@[@"打牌",@"table",@"1"],@[@"练习",@"practice",@"2"],
                           @[@"联机",@"online",@"3"],@[@"复盘",@"library",@"4"]]) {
        NSMenuItem *item = [view addItemWithTitle:row[0] action:@selector(changeMode:) keyEquivalent:row[2]];
        item.representedObject = row[1];
        item.target = self;
    }
    [view addItem:[NSMenuItem separatorItem]];
    for (NSArray *row in @[@[@"放大",@"=",@1],@[@"缩小",@"-",@(-1)],@[@"实际大小",@"0",@0]]) {
        NSMenuItem *item = [view addItemWithTitle:row[0] action:@selector(changeZoom:) keyEquivalent:row[1]];
        item.tag = [row[2] integerValue];
        item.target = self;
    }
    [view addItem:[NSMenuItem separatorItem]];
    [view addItemWithTitle:@"进入全屏幕" action:@selector(toggleFullScreen:) keyEquivalent:@"f"].keyEquivalentModifierMask =
        NSEventModifierFlagControl | NSEventModifierFlagCommand;

    NSMenu *windows = [self addMenu:@"窗口" toBar:bar];
    [windows addItemWithTitle:@"最小化" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
    [windows addItemWithTitle:@"缩放" action:@selector(performZoom:) keyEquivalent:@""];
    NSApp.windowsMenu = windows;
    NSApp.mainMenu = bar;
}

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    [self buildMenu];
    [self createWindow];
    [self startCore];
}

- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)visible {
    if (!self.managingKey) [self openTable:nil];
    return NO;
}

- (void)applicationDidUnhide:(NSNotification *)notification {
    if (self.didHide) [self openTable:nil];
}

- (BOOL)confirmExit:(NSString *)message {
    NSAlert *alert = [NSAlert new];
    alert.messageText = @"退出掼蛋研习社？";
    alert.informativeText = message;
    [alert addButtonWithTitle:@"继续使用"];
    [alert addButtonWithTitle:@"退出"];
    return [alert runModal] == NSAlertSecondButtonReturn;
}

// Wait briefly for debounced notes and record writes without blocking the
// WebKit or helper pipes. Never resubmit a coaching request on shutdown.
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)app {
    if (self.stopping || !self.solo || self.splash) return NSTerminateNow;
    if (self.managingKey || self.window.attachedSheet) return NSTerminateCancel;
    if (self.quitting) return NSTerminateLater;
    self.quitting = YES;
    NSMutableArray<NSString *> *warnings = [NSMutableArray array];
    __block BOOL replied = NO;
    void (^finish)(BOOL) = ^(BOOL timedOut) {
        if (replied) return;
        replied = YES;
        if (timedOut) [warnings addObject:@"尚未确认存档和联机状态。"];
        BOOL quit = !warnings.count || [self confirmExit:[warnings componentsJoinedByString:@"\n"]];
        if (!quit) {
            self.quitting = NO;
            if (self.solo == self.activeView && !self.didHide) [self activateSolo:@"resume"];
        }
        [app replyToApplicationShouldTerminate:quit];
    };
    dispatch_group_t checks = dispatch_group_create();
    for (WKWebView *view in (self.lobby ? @[self.solo,self.lobby] : @[self.solo])) {
        dispatch_group_enter(checks);
        NSString *check = view == self.solo ?
            @"window.GuandanDesktop?.suspend();return await window.GuandanDesktop?.prepareQuit()" :
            @"return window.GuandanLobby?.quitWarning()";
        [view callAsyncJavaScript:check arguments:@{} inFrame:nil inContentWorld:WKContentWorld.pageWorld
                completionHandler:^(id value, NSError *error) {
            if (!replied) {
                if (error) [warnings addObject:@"未能确认窗口中的保存状态。"];
                else if ([value isKindOfClass:NSString.class] && [value length]) [warnings addObject:value];
            }
            dispatch_group_leave(checks);
        }];
    }
    dispatch_group_notify(checks,dispatch_get_main_queue(),^{finish(NO);});
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 4*NSEC_PER_SEC),dispatch_get_main_queue(),^{finish(YES);});
    return NSTerminateLater;
}

- (void)applicationWillTerminate:(NSNotification *)notification {
    for (WKWebView *view in (self.lobby ? @[self.solo,self.lobby] : (self.solo ? @[self.solo] : @[]))) {
        [view.configuration.userContentController removeScriptMessageHandlerForName:@"saveReplay"];
        [view stopLoading];
        view.UIDelegate = nil;
        view.navigationDelegate = nil;
    }
    [self stopCore];
}
@end

int main(void) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        __attribute__((objc_precise_lifetime)) TableLauncher *delegate = [TableLauncher new];
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        app.delegate = delegate;
        [app run];
    }
    return 0;
}
