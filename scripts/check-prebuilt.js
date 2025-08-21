// scripts/check-prebuilt.js
const fs = require('fs');
const path = require('path');
const os = require('os');

function checkPrebuiltBinary() {
    console.log('🔍 Checking node-pty prebuilt binaries...');
    
    const platform = os.platform();
    const arch = os.arch();
    const electronVersion = process.versions.electron || 'unknown';
    const nodeAbi = process.versions.modules;
    
    console.log(`Platform: ${platform}-${arch}`);
    console.log(`Node.js: ${process.version}`);
    console.log(`Electron: ${electronVersion}`);
    console.log(`Node ABI: ${nodeAbi}`);
    console.log(`Runtime: ${process.versions.electron ? 'Electron' : 'Node.js'}`);
    
    try {
        // node-pty 모듈 경로 확인
        const nodeptyPath = path.dirname(require.resolve('node-pty/package.json'));
        console.log(`node-pty path: ${nodeptyPath}`);
        
        // 여러 가능한 바이너리 경로 확인
        const possibleBinaryPaths = [
            // Electron 전용 prebuild 경로들
            path.join(nodeptyPath, 'prebuilds', `${platform}-${arch}`, `electron-v${nodeAbi}`, 'pty.node'),
            path.join(nodeptyPath, 'prebuilds', `${platform}-${arch}`, nodeAbi, 'pty.node'),
            // 기본 build 경로들
            path.join(nodeptyPath, 'build', 'Release', 'pty.node'),
            path.join(nodeptyPath, 'build', 'Debug', 'pty.node')
        ];
        
        console.log('\n📦 Checking binary paths:');
        let foundBinary = false;
        for (const binaryPath of possibleBinaryPaths) {
            const exists = fs.existsSync(binaryPath);
            console.log(`${exists ? '✅' : '❌'} ${binaryPath}`);
            if (exists) {
                foundBinary = true;
                const stats = fs.statSync(binaryPath);
                console.log(`    Size: ${Math.round(stats.size / 1024)}KB, Modified: ${stats.mtime.toISOString()}`);
            }
        }
        
        // prebuilds 디렉토리 구조 확인
        const prebuildsPath = path.join(nodeptyPath, 'prebuilds');
        if (fs.existsSync(prebuildsPath)) {
            console.log('\n📁 Prebuilds directory structure:');
            function listDirectory(dir, indent = '') {
                try {
                    const items = fs.readdirSync(dir);
                    for (const item of items) {
                        const itemPath = path.join(dir, item);
                        const stats = fs.statSync(itemPath);
                        if (stats.isDirectory()) {
                            console.log(`${indent}📁 ${item}/`);
                            listDirectory(itemPath, indent + '  ');
                        } else {
                            const size = Math.round(stats.size / 1024);
                            console.log(`${indent}📄 ${item} (${size}KB)`);
                        }
                    }
                } catch (err) {
                    console.log(`${indent}❌ Error reading directory: ${err.message}`);
                }
            }
            listDirectory(prebuildsPath);
        } else {
            console.log('\n📁 No prebuilds directory found');
        }
        
        if (!foundBinary) {
            console.log('\n⚠️ No pty.node binary found! You may need to build it:');
            console.log('For Electron (VS Code):');
            console.log(`  cd node_modules/node-pty`);
            console.log(`  npx node-gyp rebuild --target=${electronVersion} --dist-url=https://electronjs.org/headers --arch=${arch}`);
            console.log(`  mkdir -p "prebuilds/${platform}-${arch}/electron-v${nodeAbi}"`);
            console.log(`  cp build/Release/pty.node "prebuilds/${platform}-${arch}/electron-v${nodeAbi}/pty.node"`);
            return false;
        }
        
        // 로드 테스트 시도
        console.log('\n🧪 Testing node-pty loading...');
        
        // 여러 방법으로 로드 시도
        const loadAttempts = [
            { name: 'Standard node-pty', loader: () => require('node-pty') },
            { name: '@lydell/node-pty', loader: () => require('@lydell/node-pty') },
            { name: '@homebridge/node-pty-prebuilt-multiarch', loader: () => require('@homebridge/node-pty-prebuilt-multiarch') }
        ];
        
        let loadedSuccessfully = false;
        for (const attempt of loadAttempts) {
            try {
                console.log(`  Trying ${attempt.name}...`);
                const nodePty = attempt.loader();
                console.log(`  ✅ ${attempt.name} loaded successfully`);
                console.log(`  📋 Available methods: ${Object.keys(nodePty).join(', ')}`);
                
                // 간단한 기능 테스트
                if (nodePty.spawn) {
                    const shell = platform === 'win32' ? 'cmd.exe' : 'echo';
                    const testProcess = nodePty.spawn(shell, ['test'], {
                        name: 'test',
                        cols: 80,
                        rows: 24,
                        cwd: process.cwd()
                    });
                    
                    testProcess.kill();
                    console.log(`  ✅ ${attempt.name} basic functionality test passed`);
                    loadedSuccessfully = true;
                    break;
                }
            } catch (error) {
                console.log(`  ❌ ${attempt.name} failed: ${error.message}`);
            }
        }
        
        return loadedSuccessfully;
        
    } catch (error) {
        console.log('❌ node-pty check failed:', error.message);
        console.log('💡 Extension will fallback to basic terminal mode');
        console.log('🔧 To fix this, ensure you have:');
        console.log('   - Compatible prebuilt binary for your platform and runtime');
        console.log('   - Or build tools installed (Python, Visual Studio Build Tools on Windows)');
        return false;
    }
}

function showSystemInfo() {
    console.log('\n📊 System Information:');
    console.log(`OS: ${os.type()} ${os.release()}`);
    console.log(`Architecture: ${os.arch()}`);
    console.log(`Platform: ${os.platform()}`);
    console.log(`Node.js: ${process.version}`);
    console.log(`NPM: ${process.env.npm_version || 'unknown'}`);
    
    if (process.versions.electron) {
        console.log(`Electron: ${process.versions.electron}`);
        console.log(`Node ABI: ${process.versions.modules}`);
    }
    
    console.log(`Working Directory: ${process.cwd()}`);
    console.log(`Process Title: ${process.title}`);
    console.log('');
}

if (require.main === module) {
    showSystemInfo();
    const success = checkPrebuiltBinary();
    process.exit(success ? 0 : 1);
}

module.exports = { 
    checkPrebuiltBinary,
    showSystemInfo 
};