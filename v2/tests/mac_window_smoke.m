// Compile this test runner INSTEAD of the launcher, in a disposable copy
// of the Mac bundle. It never runs the installed app or the system browser.
#define main GuandanRegularMain
#import "../launcher.m"
#undef main

static NSString *profile;
static void finishTest(NSString *why) {
    fprintf(stderr, "AppKit smoke test failed: %s\n", why.UTF8String);
    exit(2);
}

@interface WindowTest : TableLauncher
@property NSInteger step;
@property BOOL checking;
@property int wait;
@end

@implementation WindowTest
- (NSDictionary *)environmentForCore:(NSURL *)core {
    NSMutableDictionary *env = [[super environmentForCore:core] mutableCopy];
    env[@"HOME"] = profile;
    env[@"GD_PORT"] = @"0";
    [env removeObjectForKey:@"GD_NATIVE_KEYS"];
    return env;
}
- (WKWebsiteDataStore *)websiteDataStore {return WKWebsiteDataStore.nonPersistentDataStore;}
- (void)alert:(NSString *)title detail:(NSString *)detail {
    finishTest([title stringByAppendingString:detail]);
}
- (BOOL)confirmExit:(NSString *)message {finishTest(message);return NO;}

- (void)advance {
    fprintf(stderr,"Passed native step %ld\n",(long)self.step);
    self.wait = 0;
    self.step++;
}
- (void)eval:(NSString *)js {
    self.checking = YES;
    [self.activeView evaluateJavaScript:js completionHandler:^(id value,NSError *error) {
        self.checking = NO;
        if (error) finishTest(error.localizedDescription);
        else if ([value boolValue]) [self advance];
    }];
}
- (void)command:(NSString *)key {
    NSEvent *event = [NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint
                                  modifierFlags:NSEventModifierFlagCommand timestamp:0
                                    windowNumber:self.window.windowNumber context:nil
                                      characters:key charactersIgnoringModifiers:key isARepeat:NO keyCode:0];
    if (![NSApp.mainMenu performKeyEquivalent:event]) finishTest([@"Menu key " stringByAppendingString:key]);
    [self advance];
}
- (void)takeSnapshot {
    self.checking = YES;
    [self.activeView takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *image, NSError *error) {
        if (error || !image) finishTest(@"Missing WebKit image");
        NSBitmapImageRep *rep = [NSBitmapImageRep imageRepWithData:image.TIFFRepresentation];
        NSString *path = [profile stringByAppendingPathComponent:@"window.png"];
        if(![[rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:path atomically:YES])
            finishTest(@"Could not write the snapshot");
        self.checking = NO;
        [self advance];
    }];
}
- (void)cancelPanel {
    NSWindow *panel = self.window.attachedSheet;
    if (!panel || ![panel isKindOfClass:NSSavePanel.class]) return;
    [(NSSavePanel *)panel cancel:nil];
    [self advance];
}
- (void)tick {
    if (++self.wait>120) finishTest([NSString stringWithFormat:@"Timeout at step %ld",(long)self.step]);
    if (self.checking || self.quitting) return;
    switch (self.step) {
        case 0:
            if (self.splash || !self.activeView) return;
            if ([self isLocalPage:[NSURL URLWithString:@"file:///tmp/test"]] ||
                [self isLocalPage:[NSURL URLWithString:@"https://example.org"]] ||
                [self isLocalPage:[NSURL URLWithString:@"http://127.0.0.1:18768/"]] ||
                [self isLocalPage:[self.table URLByAppendingPathComponent:@"api/status"]])
                finishTest(@"Navigation policy");
            [self eval:@"!!(window.GuandanDesktop && document.querySelector('.board') && document.querySelector('.app-version')?.textContent==='2.4.0')"]; break;
        case 1: [self takeSnapshot]; break;
        case 2: [self command:@"2"];break;
        case 3: [self eval:@"!!document.querySelector('.gp-practice')"];break;
        case 4: [self eval:@"document.querySelector('a.back-lobby').click();true"];break;
        case 5:
            if(!self.lobby||self.lobby!=self.activeView||self.lobby.loading)return;
            [self eval:@"!!(window.GuandanLobby&&document.querySelector('#archive'))"];break;
        case 6: [self eval:@"document.querySelector('#archive').click();true"];break;
        case 7:
            if(self.activeView!=self.solo)return;
            [self eval:@"!!document.querySelector('.library-intro')"];break;
        case 8: [self command:@"i"];break;
        case 9: [self cancelPanel];break;
        case 10:
            if (self.window.attachedSheet) return;
            [self eval:@"window.webkit.messageHandlers.saveReplay.postMessage(JSON.stringify({initial:[],actions:[],id:'mock'}));true"];break;
        case 11: [self cancelPanel];break;
        case 12:
            if (self.window.attachedSheet) return;
            [self command:@"1"];break;
        case 13: [self eval:@"!!document.querySelector('.board')"];break;
        case 14: [self.window performClose:nil];[self advance];break;
        case 15:
            if (self.window.visible || !self.didHide || !self.core.running) return;
            [self openTable:nil];[self advance];break;
        case 16:
            if (!self.window.visible) return;
            [self command:@"3"];break;
        case 17:
            if (self.lobby!=self.activeView) return;
            [self command:@"4"];break;
        case 18:
            if(self.solo!=self.activeView)return;
            [self eval:@"!!document.querySelector('.library-intro')"];break;
        case 19: [self command:@"q"];break;
    }
}
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    [super applicationDidFinishLaunching:notification];
    [NSTimer scheduledTimerWithTimeInterval:0.15 repeats:YES block:^(__unused NSTimer *timer){[self tick];}];
}
- (void)applicationWillTerminate:(NSNotification *)notification {
    [super applicationWillTerminate:notification];
    if(self.step<19)finishTest(@"Unexpected quit");
    fprintf(stderr,"Mac window, shortcuts, native sheets, retained views and shutdown passed\n");
}
@end

int main(int argc, const char **argv) {
    @autoreleasepool {
        if(argc!=2 || ![NSBundle.mainBundle.bundleIdentifier isEqual:@"org.guandan.study.tests.window"]) return 3;
        profile=[NSString stringWithUTF8String:argv[1]];
        if (![profile hasPrefix:@"/private/tmp/gd230test-"] ||
            [NSFileManager.defaultManager contentsOfDirectoryAtPath:profile error:NULL].count) return 4;
        NSApplication *app = NSApplication.sharedApplication;
        __attribute__((objc_precise_lifetime)) WindowTest *delegate = [WindowTest new];
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        app.delegate = delegate;
        [app run];
    }
    return 0;
}
