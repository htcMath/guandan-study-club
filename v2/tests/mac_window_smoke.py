"""Run in a disposable, separately identified .app with an empty home and no API credentials."""
import os, plistlib, subprocess, tempfile, shutil
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
archive=ROOT/'v2/dist/掼蛋研习社-2.4.0-Mac.zip'
def run(*args,**kwargs):
    return subprocess.run(args,cwd=ROOT,check=True,**kwargs)
with tempfile.TemporaryDirectory(prefix='gd230test-',dir='/private/tmp') as td:
    temp=Path(td)
    home=temp/'home'
    home.mkdir()
    app=temp/'test'/'掼蛋研习社.app'
    run('ditto','-x','-k',archive,app.parent)
    run('codesign','--verify','--deep','--strict',app)
    plist=app/'Contents/Info.plist'
    info=plistlib.loads(plist.read_bytes())
    assert info['CFBundleShortVersionString']=='2.4.0'
    (app/'Contents/MacOS/GuandanOnline').rename(temp/'production-launcher')
    info.update(CFBundleIdentifier='org.guandan.study.tests.window',CFBundleName='掼蛋窗口自测',
                CFBundleDisplayName='掼蛋窗口自测', CFBundleExecutable='WindowTest')
    plist.write_bytes(plistlib.dumps(info))
    exe=app/'Contents/MacOS/WindowTest'
    run('clang','-target','arm64-apple-macos14.0','-fobjc-arc','-Os','-Wall','-Wextra','-Werror',
        '-framework','Cocoa','-framework','Security','-framework','WebKit','-framework','UniformTypeIdentifiers',
        'v2/tests/mac_window_smoke.m','v2/APIKey.m','-o',exe)
    run('codesign','--force','--sign','-','--timestamp=none',app)
    run('codesign','--verify','--deep','--strict',app)
    result=run(exe,home,timeout=50,env={'HOME':str(home),'PATH':'/usr/bin:/bin','LANG':'en_US.UTF-8','TMPDIR':str(temp)})
    if os.environ.get("GD_TEST_SHOTS"):
        shutil.copyfile(home/'window.png',Path(os.environ['GD_TEST_SHOTS'])/'mac-window.png')
