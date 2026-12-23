#import <Cocoa/Cocoa.h>
#import <Security/Security.h>

// The locally signed launcher uses the Mac login keychain. All operations
// address this one generic password, including the existence check.
static NSMutableDictionary *GDKeyQuery(void) {
    return [@{
        (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService: @"org.guandan.study.public.openai",
        (__bridge id)kSecAttrAccount: @"api-key",
        (__bridge id)kSecAttrSynchronizable: @NO
    } mutableCopy];
}

static BOOL GDValidKey(NSString *key) {
    if (key.length < 19 || key.length > 503 || ![key hasPrefix:@"sk-"]) return NO;
    NSCharacterSet *allowed = [NSCharacterSet characterSetWithCharactersInString:
        @"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-"];
    return [key rangeOfCharacterFromSet:allowed.invertedSet].location == NSNotFound;
}

BOOL GDHasKey(void) {
    NSMutableDictionary *query = GDKeyQuery();
    query[(__bridge id)kSecMatchLimit] = (__bridge id)kSecMatchLimitOne;
    query[(__bridge id)kSecUseAuthenticationUI] = (__bridge id)kSecUseAuthenticationUISkip;
    return SecItemCopyMatching((__bridge CFDictionaryRef)query, NULL) == errSecSuccess;
}

NSString *GDReadKey(void) {
    NSMutableDictionary *query = GDKeyQuery();
    query[(__bridge id)kSecMatchLimit] = (__bridge id)kSecMatchLimitOne;
    query[(__bridge id)kSecReturnData] = @YES;
    CFTypeRef item = NULL;
    OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &item);
    NSData *data = CFBridgingRelease(item);
    if (status != errSecSuccess || ![data isKindOfClass:NSData.class]) return nil;
    NSString *key = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    return GDValidKey(key) ? key : nil;
}

static BOOL GDSaveKey(NSString *key) {
    NSDictionary *query = GDKeyQuery();
    NSDictionary *value = @{(__bridge id)kSecValueData:[key dataUsingEncoding:NSUTF8StringEncoding]};
    NSMutableDictionary *item = [query mutableCopy];
    [item addEntriesFromDictionary:value];
    item[(__bridge id)kSecAttrLabel] = @"掼蛋研习社 · OpenAI API Key";
    OSStatus status = SecItemAdd((__bridge CFDictionaryRef)item, NULL);
    // Replace in place so a failed update never deletes the existing key.
    if (status == errSecDuplicateItem)
        status = SecItemUpdate((__bridge CFDictionaryRef)query, (__bridge CFDictionaryRef)value);
    return status == errSecSuccess;
}

static void GDKeyError(NSString *title, NSString *message) {
    NSAlert *alert = [NSAlert new];
    alert.messageText = title;
    alert.informativeText = message;
    [alert addButtonWithTitle:@"好"];
    [alert runModal];
}

BOOL GDEditKey(void) {
    NSCAssert(NSThread.isMainThread, @"Key editor must run on the main thread");
    [NSApp activate];
    NSAlert *alert = [NSAlert new];
    alert.messageText = @"保存或更新 OpenAI API Key";
    alert.informativeText = @"请复制你的 OpenAI API Key，在下方按 ⌘V 粘贴。\n"
        @"密钥保存在这台 Mac 的钥匙串中。保存会替换掼蛋研习社的旧密钥，不会发起讲评。";
    NSSecureTextField *field = [[NSSecureTextField alloc] initWithFrame:NSMakeRect(0,0,336,26)];
    field.placeholderString = @"sk-…";
    field.usesSingleLineMode = YES;
    field.editable = YES;
    field.selectable = YES;
    alert.accessoryView = field;
    [alert addButtonWithTitle:@"保存"];
    [alert addButtonWithTitle:@"取消"].keyEquivalent = @"\e";
    [alert layout];
    alert.window.restorable = NO;
    alert.window.initialFirstResponder = field;
    [alert.window makeFirstResponder:field];
    NSModalResponse answer = [alert runModal];
    NSString *key = nil;
    if (answer == NSAlertFirstButtonReturn) {
        key = [field.stringValue stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    }
    [alert.window endEditingFor:field];
    field.stringValue = @"";
    if (!key) return NO;
    if (!GDValidKey(key)) {
        GDKeyError(@"密钥格式不正确", @"请复制完整的 OpenAI API Key。密钥应以 sk- 开头，后面有 16 至 500 个字母、数字、下划线或连字符。");
        return NO;
    }
    if (!GDSaveKey(key)) {
        GDKeyError(@"未能保存密钥", @"请确认本机登录钥匙串已解锁，并允许掼蛋研习社保存密钥后再试。");
        return NO;
    }
    return YES;
}

BOOL GDForgetKey(void) {
    NSCAssert(NSThread.isMainThread, @"Key removal must run on the main thread");
    [NSApp activate];
    NSAlert *alert = [NSAlert new];
    alert.alertStyle = NSAlertStyleWarning;
    alert.messageText = @"删除掼蛋研习社保存的密钥？";
    alert.informativeText = @"只会删除本应用在这台 Mac 的钥匙串中保存的副本。「密码」中的原记录不受影响，OpenAI 上的密钥仍然有效。";
    [alert addButtonWithTitle:@"取消"];
    NSButton *remove = [alert addButtonWithTitle:@"删除本机副本"];
    remove.hasDestructiveAction = YES;
    remove.keyEquivalent = @"";
    if ([alert runModal] != NSAlertSecondButtonReturn) return NO;
    OSStatus status = SecItemDelete((__bridge CFDictionaryRef)GDKeyQuery());
    if (status == errSecSuccess) return YES;
    GDKeyError(@"未删除密钥", status == errSecItemNotFound
        ? @"这台 Mac 的钥匙串中没有掼蛋研习社保存的密钥。"
        : @"请确认本机登录钥匙串已解锁，并允许掼蛋研习社删除密钥后再试。");
    return NO;
}
