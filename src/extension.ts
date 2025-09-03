import * as vscode from 'vscode';
import * as os from 'os';
import { spawn, ChildProcess } from 'child_process';

console.log('🔍 Extension loading started...');

export function activate(context: vscode.ExtensionContext) {
    console.log('🚀 Extension activated!');

    let terminal: vscode.Terminal | null = null;
    let writeEmitter: vscode.EventEmitter<string> | null = null;
    let currentProcess: ChildProcess | null = null;
    let webviewPanel: vscode.WebviewPanel | null = null;
    let currentDirectory = process.cwd();

    // WebUI 전용 출력 함수
    function writeWebOnly(data: string) {
        webviewPanel?.webview.postMessage({
            command: 'terminalOutput',
            data: data
        });
    }

    // 터미널이 닫혔을 때 감지하는 이벤트 리스너
    const terminalCloseListener = vscode.window.onDidCloseTerminal((closedTerminal) => {
        if (terminal && closedTerminal === terminal) {
            console.log('🔄 Terminal was closed, resetting reference');
            terminal = null;
            writeEmitter = null;
            if (currentProcess) {
                currentProcess.kill();
                currentProcess = null;
            }
        }
    });

    // Pseudoterminal 생성 함수 (WebUI 전용 출력)
    function createPseudoterminal(): vscode.Terminal {
        if (terminal) {
            return terminal;
        }

        writeEmitter = new vscode.EventEmitter<string>();
        
        const pty: vscode.Pseudoterminal = {
            onDidWrite: writeEmitter.event,
            
            open() {
                // VS Code 터미널에는 아무것도 출력하지 않음
                // writeEmitter?.fire() 호출 없음
                
                // WebUI에만 출력
                writeWebOnly('\x1b[32m터미널이 준비되었습니다!\x1b[0m\r\n');
                writeWebOnly(`\x1b[36m현재 디렉토리: \x1b[0m${currentDirectory}\r\n`);
                writeWebOnly('\x1b[33m$ \x1b[0m');
            },
            
            close() {
                if (currentProcess) {
                    currentProcess.kill();
                    currentProcess = null;
                }
            },
            
            handleInput(data: string) {
                // 사용자가 VS Code 터미널에서 입력하는 경우 무시
                // WebUI에서만 입력을 받도록 함
                console.log('VS Code terminal input ignored:', data);
            }
        };

        terminal = vscode.window.createTerminal({ 
            name: 'Code Assistant Terminal (Background)', 
            pty: pty
        });

        return terminal;
    }

    // 명령어 실행 함수 (WebUI 전용 출력)
    function executeCommand(command: string): Promise<void> {
        return new Promise((resolve, reject) => {
            if (!writeEmitter) {
                reject(new Error('터미널이 준비되지 않았습니다.'));
                return;
            }

            // 현재 실행 중인 프로세스가 있으면 종료
            if (currentProcess) {
                currentProcess.kill();
            }

            console.log(`🔍 Executing command: "${command}"`);

            // VS Code 터미널에는 출력하지 않음
            // writeEmitter.fire() 호출 없음
            
            // WebUI에만 명령어 표시
            writeWebOnly(`\x1b[36m> ${command}\x1b[0m\r\n`);
            
            // WebUI에 명령어 실행 시작 알림
            webviewPanel?.webview.postMessage({
                command: 'commandStarted',
                commandText: command
            });

            // 환경 변수 설정 개선
            const env = {
                ...process.env,
                PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
                SHELL: process.env.SHELL || '/bin/bash',
                HOME: process.env.HOME || os.homedir(),
                USER: process.env.USER || 'user'
            };

            // 쉘에서 명령어 실행
            const shell = os.platform() === 'win32' ? 'cmd.exe' : '/bin/bash';
            const args = os.platform() === 'win32' ? ['/c', command] : ['-c', command];
            
            console.log(`🔍 Shell: ${shell}, Args: ${JSON.stringify(args)}, CWD: ${currentDirectory}`);
            
            currentProcess = spawn(shell, args, {
                cwd: currentDirectory,
                env: env,
                stdio: ['pipe', 'pipe', 'pipe']
            });

            let outputData = '';

            currentProcess.stdout?.on('data', (data: Buffer) => {
                const text = data.toString();
                outputData += text;
                
                // VS Code 터미널에는 출력하지 않음
                // writeEmitter?.fire() 호출 없음
                
                // WebUI에만 실시간 출력 전송
                writeWebOnly(text.replace(/\n/g, '\r\n'));
            });

            currentProcess.stderr?.on('data', (data: Buffer) => {
                const text = data.toString();
                outputData += text;
                
                // VS Code 터미널에는 출력하지 않음
                // writeEmitter?.fire() 호출 없음
                
                // WebUI에만 에러 출력 전송 (빨간색)
                writeWebOnly(`\x1b[31m${text.replace(/\n/g, '\r\n')}\x1b[0m`);
            });

            currentProcess.on('close', (code) => {
                currentProcess = null;
                
                console.log(`🔍 Command "${command}" finished with exit code: ${code}`);
                
                // VS Code 터미널에는 출력하지 않음
                // writeEmitter?.fire() 호출 없음
                
                // WebUI에만 종료 상태 표시
                const exitMessage = code === 0 
                    ? '\x1b[32m✅ 명령어가 성공적으로 완료되었습니다.\x1b[0m' 
                    : `\x1b[31m❌ 명령어가 종료 코드 ${code}로 완료되었습니다.\x1b[0m`;
                
                writeWebOnly(exitMessage + '\r\n');
                writeWebOnly('\x1b[33m$ \x1b[0m');
                
                // WebUI에 명령어 완료 알림
                webviewPanel?.webview.postMessage({
                    command: 'commandCompleted',
                    commandText: command,
                    exitCode: code,
                    output: outputData
                });

                resolve();
            });

            currentProcess.on('error', (error) => {
                currentProcess = null;
                console.error(`🔍 Command "${command}" error:`, error);
                
                // VS Code 터미널에는 출력하지 않음
                // writeEmitter?.fire() 호출 없음
                
                // WebUI에만 에러 메시지 표시
                writeWebOnly(`\x1b[31m❌ 명령어 실행 오류: ${error.message}\x1b[0m\r\n`);
                writeWebOnly('\x1b[33m$ \x1b[0m');
                
                // WebUI에 에러 알림
                webviewPanel?.webview.postMessage({
                    command: 'terminalError',
                    error: error.message
                });

                reject(error);
            });
        });
    }

    // 터미널 종료 함수 (개선)
    function terminateTerminal() {
        console.log('🔄 Terminating terminal...');
        
        // 실행 중인 프로세스 종료
        if (currentProcess) {
            currentProcess.kill('SIGTERM');
            currentProcess = null;
            console.log('🔄 Current process terminated');
        }
        
        // writeEmitter 먼저 정리
        if (writeEmitter) {
            writeEmitter.dispose();
            writeEmitter = null;
            console.log('🔄 WriteEmitter disposed');
        }
        
        // VS Code 터미널 강제 종료
        if (terminal) {
            try {
                // 터미널 이름으로 찾아서 강제 종료
                const allTerminals = vscode.window.terminals;
                const targetTerminal = allTerminals.find(t => t === terminal);
                
                if (targetTerminal) {
                    // 터미널에 exit 명령어 전송하여 프로세스 종료
                    targetTerminal.sendText('exit', true);
                    
                    // 짧은 지연 후 dispose 호출
                    setTimeout(() => {
                        targetTerminal.dispose();
                        console.log('🔄 VS Code terminal forcefully disposed');
                    }, 100);
                } else {
                    terminal.dispose();
                }
                
                terminal = null;
                console.log('🔄 VS Code terminal terminated');
                
            } catch (error) {
                console.error('❌ Error disposing terminal:', error);
                // 오류가 발생해도 참조는 정리
                terminal = null;
            }
        }
        
        // WebUI에 터미널 종료 알림
        webviewPanel?.webview.postMessage({
            command: 'terminalTerminated'
        });
        
        console.log('✅ Terminal completely terminated');
    }

    // 더 강력한 터미널 강제 종료 함수 추가
    function forceTerminateAllTerminals() {
        console.log('🔄 Force terminating all Code Assistant terminals...');
        
        // 모든 터미널 검사하여 우리가 만든 터미널 찾아서 종료
        const allTerminals = vscode.window.terminals;
        const terminalsToClose = allTerminals.filter(t => 
            t.name.includes('Code Assistant') || 
            t.name.includes('Background')
        );
        
        terminalsToClose.forEach(term => {
            try {
                term.sendText('exit', true);
                setTimeout(() => {
                    term.dispose();
                }, 200);
                console.log(`🔄 Forced termination of terminal: ${term.name}`);
            } catch (error) {
                console.error(`❌ Error force terminating terminal ${term.name}:`, error);
            }
        });
        
        // 내부 참조 정리
        if (currentProcess) {
            currentProcess.kill('SIGKILL');
            currentProcess = null;
        }
        
        if (writeEmitter) {
            writeEmitter.dispose();
            writeEmitter = null;
        }
        
        terminal = null;
        
        // WebUI에 강제 종료 완료 알림
        webviewPanel?.webview.postMessage({
            command: 'allTerminalsTerminated'
        });
        
        console.log('✅ All Code Assistant terminals forcefully terminated');
    }

    const disposable = vscode.commands.registerCommand('vscode-webview-sample.openWebview', () => {
        const panel = vscode.window.createWebviewPanel(
            'sampleWebview',
            'Code Assistant Terminal (WebUI Only)', 
            vscode.ViewColumn.One,
            { enableScripts: true }
        );

        webviewPanel = panel;
        panel.webview.html = getWebviewContent();

        panel.webview.onDidReceiveMessage(async message => {
            switch (message.command) {
                case 'createTerminal':
                    try {
                        const activeTerminal = createPseudoterminal();
                        // 터미널을 표시하지 않음 (백그라운드 유지)
                        // activeTerminal.show();

                        panel.webview.postMessage({
                            command: 'terminalReady',
                            method: 'Pseudoterminal (WebUI Only)'
                        });
                    } catch (error: any) {
                        console.error('❌ Failed to create terminal:', error);
                        panel.webview.postMessage({
                            command: 'terminalError',
                            error: error?.message || 'Failed to create terminal'
                        });
                    }
                    break;

                case 'executeCommand':
                    try {
                        if (!terminal) {
                            terminal = createPseudoterminal();
                        }
                        
                        await executeCommand(message.commandText);
                    } catch (error: any) {
                        console.error('❌ Command execution failed:', error);
                        panel.webview.postMessage({
                            command: 'terminalError',
                            error: error?.message || 'Failed to execute command'
                        });
                    }
                    break;

                case 'userInput':
                    // 사용자가 터미널에 직접 입력한 명령어 처리
                    console.log(`🔍 User input received: "${message.input}"`);
                    try {
                        if (!terminal) {
                            terminal = createPseudoterminal();
                        }
                        
                        await executeCommand(message.input);
                    } catch (error: any) {
                        console.error('❌ User input execution failed:', error);
                        panel.webview.postMessage({
                            command: 'terminalError',
                            error: error?.message || 'Failed to execute user input'
                        });
                    }
                    break;

                case 'clearTerminal':
                    // VS Code 터미널은 클리어하지 않음 (어차피 출력 안 함)
                    // WebUI 터미널만 클리어
                    panel.webview.postMessage({
                        command: 'clearWebTerminal'
                    });
                    // 새 프롬프트를 WebUI에 표시
                    writeWebOnly('\x1b[33m$ \x1b[0m');
                    break;

                case 'showTerminal':
                    if (terminal) {
                        terminal.show();
                        // 사용자에게 안내 메시지
                        writeWebOnly('\r\n\x1b[33m💡 VS Code 터미널이 열렸지만, 모든 출력은 WebUI에서만 확인할 수 있습니다.\x1b[0m\r\n');
                        writeWebOnly('\x1b[33m$ \x1b[0m');
                    }
                    break;

                case 'hideTerminal':
                    if (terminal) {
                        terminal.hide();
                    }
                    break;

                case 'checkTerminalStatus':
                    const activeTerminals = vscode.window.terminals;
                    const isActive = terminal && activeTerminals.includes(terminal);
                    panel.webview.postMessage({
                        command: 'terminalStatus',
                        isActive: isActive,
                        terminalCount: activeTerminals.length,
                        mode: 'webui-only'
                    });
                    break;

                case 'terminateTerminal':
                    try {
                        terminateTerminal();
                    } catch (error: any) {
                        console.error('❌ Failed to terminate terminal:', error);
                        panel.webview.postMessage({
                            command: 'terminalError',
                            error: error?.message || 'Failed to terminate terminal'
                        });
                    }
                    break;

                case 'forceTerminateAll':
                    try {
                        forceTerminateAllTerminals();
                    } catch (error: any) {
                        console.error('❌ Failed to force terminate terminals:', error);
                        panel.webview.postMessage({
                            command: 'terminalError',
                            error: error?.message || 'Failed to force terminate terminals'
                        });
                    }
                    break;

                case 'killProcess':
                    // 현재 실행 중인 프로세스만 강제 종료
                    try {
                        if (currentProcess) {
                            currentProcess.kill('SIGKILL');
                            currentProcess = null;
                            writeWebOnly('\r\n\x1b[31m⚠️ 프로세스가 강제 종료되었습니다.\x1b[0m\r\n');
                            writeWebOnly('\x1b[33m$ \x1b[0m');
                            
                            panel.webview.postMessage({
                                command: 'processKilled'
                            });
                        } else {
                            writeWebOnly('\r\n\x1b[33m💡 실행 중인 프로세스가 없습니다.\x1b[0m\r\n');
                            writeWebOnly('\x1b[33m$ \x1b[0m');
                        }
                    } catch (error: any) {
                        console.error('❌ Failed to kill process:', error);
                        panel.webview.postMessage({
                            command: 'terminalError',
                            error: error?.message || 'Failed to kill process'
                        });
                    }
                    break;
            }
        });

        panel.onDidDispose(() => {
            console.log('📱 Webview panel disposed');
            webviewPanel = null;
            if (currentProcess) {
                currentProcess.kill();
                currentProcess = null;
            }
        });
    });

    context.subscriptions.push(disposable, terminalCloseListener);
}

function getWebviewContent(): string {
    return `<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/xterm@5.3.0/css/xterm.css" />
    <script src="https://cdn.jsdelivr.net/npm/xterm@5.3.0/lib/xterm.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/xterm-addon-fit@0.8.0/lib/xterm-addon-fit.js"></script>
    <style>
        body { 
            font-family: var(--vscode-font-family); 
            color: var(--vscode-foreground);
            background: var(--vscode-editor-background);
            padding: 20px;
            margin: 0;
        }
        .card {
            background: var(--vscode-editor-inactiveSelectionBackground);
            border: 1px solid var(--vscode-panel-border);
            padding: 20px;
            margin: 20px 0;
            border-radius: 8px;
        }
        button {
            background: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
            border: none;
            padding: 10px 20px;
            margin: 5px;
            border-radius: 4px;
            cursor: pointer;
        }
        button:hover {
            background: var(--vscode-button-hoverBackground);
        }
        button:disabled {
            opacity: 0.5;
            cursor: not-allowed;
        }
        .terminal-container {
            background: #000;
            border: 1px solid var(--vscode-panel-border);
            border-radius: 4px;
            padding: 10px;
            margin: 10px 0;

            /* ✅ 기본 높이 75px + 유저 리사이즈 핸들 */
            height: 75px;
            min-height: 60px;
            max-height: 80vh;
            resize: vertical;
            overflow: auto; /* resize 기능이 동작하려면 auto/scroll 이어야 함 */
        }
        .terminal-info {
            background: var(--vscode-textCodeBlock-background);
            padding: 10px;
            margin: 10px 0;
            border-radius: 4px;
            font-family: monospace;
        }
        input {
            width: 70%;
            padding: 8px;
            margin: 10px 5px;
            background: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-input-border);
            border-radius: 4px;
        }
        .status {
            display: inline-block;
            padding: 4px 8px;
            border-radius: 12px;
            font-size: 12px;
            font-weight: bold;
        }
        .status.ready {
            background: #28a745;
            color: white;
        }
        .status.error {
            background: #dc3545;
            color: white;
        }
        .status.pending {
            background: #ffc107;
            color: black;
        }
        .button-group {
            display: flex;
            flex-wrap: wrap;
            gap: 5px;
            margin: 10px 0;
        }
        .terminal-controls {
            margin-bottom: 10px;
        }
        #terminal {
            height: 100%;
            width: 100%;
        }
        .webui-mode {
            background: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%);
            color: white;
            padding: 15px;
            border-radius: 8px;
            margin: 10px 0;
            text-align: center;
        }
        .danger-btn {
            background: #dc3545 !important;
            color: white !important;
        }
        .danger-btn:hover {
            background: #c82333 !important;
        }
        .warning-btn {
            background: #ffc107 !important;
            color: black !important;
        }
        .warning-btn:hover {
            background: #e0a800 !important;
        }
    </style>
</head>
<body>
    <h1>🚀 Code Assistant Terminal (WebUI 전용)</h1>
    
    <div class="webui-mode">
        <strong>🎯 WebUI 전용 모드</strong><br>
        Pseudoterminal의 모든 쉘 기능을 사용하되, 출력은 오직 WebUI에서만 확인할 수 있습니다!
    </div>
    
    <div class="card">
        <h2>📟 Pseudoterminal 제어 (WebUI 전용 출력)</h2>
        <p>진짜 쉘 세션의 모든 기능 + WebUI에서만 출력 확인</p>
        
        <div class="terminal-controls">
            <button onclick="createTerminal()">터미널 생성</button>
            <button onclick="terminateTerminal()" id="terminateBtn" class="danger-btn">터미널 종료</button>
            <button onclick="forceTerminateAll()" id="forceTerminateBtn" class="danger-btn">모든 터미널 강제종료</button>
            <button onclick="killProcess()" id="killBtn" class="warning-btn">프로세스 강제종료</button>
            <button onclick="clearTerminal()" id="clearBtn">터미널 지우기</button>
            <button onclick="showTerminal()" id="showBtn">VS Code 터미널 보기</button>
            <button onclick="hideTerminal()" id="hideBtn">VS Code 터미널 숨기기</button>
            <button onclick="checkStatus()" id="statusBtn">상태 확인</button>
            <span id="terminalStatus" class="status">대기중</span>
        </div>
        
        <div class="terminal-info" id="terminalInfo">
            Pseudoterminal이 백그라운드에서 생성되어 진짜 쉘의 모든 기능을 사용할 수 있습니다.<br/>
            모든 출력은 아래 WebUI 터미널에서만 확인됩니다!
        </div>
    </div>
    
    <div class="card">
        <h2>🖥️ WebUI 터미널 (모든 출력)</h2>
        <div class="terminal-container" id="terminalContainer">
            <div id="terminal"></div>
        </div>
    </div>
    
    <div class="card">
        <h2>🔧 빠른 명령어</h2>
        <p>진짜 쉘 세션에서 실행되므로 cd, export 등이 다음 명령어에도 유지됩니다!</p>
        <div class="button-group">
            <button onclick="executeCommand('ls -la')" class="cmd-btn">ls -la</button>
            <button onclick="executeCommand('pwd')" class="cmd-btn">pwd</button>
            <button onclick="executeCommand('whoami')" class="cmd-btn">whoami</button>
            <button onclick="executeCommand('cd /tmp')" class="cmd-btn">cd /tmp</button>
            <button onclick="executeCommand('pwd')" class="cmd-btn">pwd (다시)</button>
            <button onclick="executeCommand('export TEST=hello')" class="cmd-btn">export TEST=hello</button>
            <button onclick="executeCommand('echo $TEST')" class="cmd-btn">echo $TEST</button>
            <button onclick="executeCommand('date')" class="cmd-btn">날짜</button>
        </div>
        
        <div style="margin-top: 15px;">
            <input id="customCommand" placeholder="사용자 정의 명령어 입력" onkeypress="handleCommandKey(event)">
            <button onclick="executeCustomCommand()">실행</button>
        </div>
        
        <div style="margin-top: 10px;">
            <small>💡 cd, export 등의 명령어가 다음 명령어에도 계속 유지됩니다!</small>
        </div>
    </div>

    <script>
        const vscode = acquireVsCodeApi();
        let terminalReady = false;
        let term;
        let fitAddon;
        let currentLine = '';
        let commandHistory = [];
        let historyIndex = -1;
        let ro; // ResizeObserver 핸들
        
        // xterm.js 터미널 초기화
        function initTerminal() {
            if (term) {
                term.dispose();
            }
            
            term = new Terminal({
                cursorBlink: true,
                fontSize: 14,
                fontFamily: 'Consolas, "Courier New", monospace',
                theme: {
                    background: '#1e1e1e',
                    foreground: '#d4d4d4',
                    cursor: '#d4d4d4',
                    selection: '#264f78',
                    black: '#000000',
                    red: '#cd3131',
                    green: '#0dbc79',
                    yellow: '#e5e510',
                    blue: '#2472c8',
                    magenta: '#bc3fbc',
                    cyan: '#11a8cd',
                    white: '#e5e5e5',
                    brightBlack: '#666666',
                    brightRed: '#f14c4c',
                    brightGreen: '#23d18b',
                    brightYellow: '#f5f543',
                    brightBlue: '#3b8eea',
                    brightMagenta: '#d670d6',
                    brightCyan: '#29b8db',
                    brightWhite: '#e5e5e5'
                }
            });
            
            // Fit addon 초기화
            fitAddon = new FitAddon.FitAddon();
            term.loadAddon(fitAddon);
            
            // 터미널을 DOM에 연결
            const termEl = document.getElementById('terminal');
            const container = document.getElementById('terminalContainer');
            term.open(termEl);

            // 1) 즉시 1차 fit
            fitAddon.fit();

            // 2) 웹폰트 로딩 이후 다시 fit + 초기 높이를 "약 5라인"으로 보정 (최소 75px)
            const setInitialHeightForFiveRows = () => {
                try {
                    // xterm 내부 DOM에서 첫 줄의 높이를 측정
                    const row = termEl.querySelector('.xterm-rows > div');
                    if (row) {
                        const rowH = row.getBoundingClientRect().height || 0;
                        // 컨테이너 padding(상하 10px씩) 고려
                        const targetPx = Math.max(75, Math.ceil(rowH * 5) + 20);
                        container.style.height = targetPx + 'px';
                    }
                } catch (_) {}
                fitAddon.fit();
            };
            // document.fonts API가 있으면 폰트 준비 후 보정
            if (document.fonts && document.fonts.ready) {
                document.fonts.ready.then(setInitialHeightForFiveRows);
            } else {
                // 폰트 API가 없다면 약간 늦춰서 한 번 시도
                setTimeout(setInitialHeightForFiveRows, 50);
            }
            
            // 창 리사이즈 시에도 fit
            window.addEventListener('resize', () => {
                if (fitAddon) fitAddon.fit();
            });

            // 컨테이너 리사이즈 감지 → fit
            if (ro) ro.disconnect();
            ro = new ResizeObserver(() => {
                if (fitAddon) fitAddon.fit();
            });
            ro.observe(container);

            // 사용자 입력 처리
            term.onData(data => {
                const code = data.charCodeAt(0);
                
                // Ctrl+C 처리 (프로세스 중단)
                if (code === 3) { // Ctrl+C
                    vscode.postMessage({ command: 'killProcess' });
                    term.write('^C\\r\\n$ ');
                    currentLine = '';
                    return;
                }
                
                if (code === 13) { // Enter
                    if (currentLine.trim()) {
                        console.log('Sending user input:', currentLine.trim());
                        
                        // 명령어 실행
                        commandHistory.push(currentLine.trim());
                        historyIndex = commandHistory.length;
                        
                        term.write('\\r\\n');
                        vscode.postMessage({
                            command: 'userInput',
                            input: currentLine.trim()
                        });
                        currentLine = '';
                    } else {
                        term.write('\\r\\n$ ');
                    }
                } else if (code === 127) { // Backspace
                    if (currentLine.length > 0) {
                        currentLine = currentLine.slice(0, -1);
                        term.write('\\b \\b');
                    }
                } else if (code === 27) { // Escape sequences (화살표 키 등)
                    if (data.length === 3) {
                        if (data[2] === 'A') { // Up arrow
                            if (historyIndex > 0) {
                                // 현재 라인 지우기
                                term.write('\\r$ ');
                                term.write(' '.repeat(currentLine.length));
                                term.write('\\r$ ');
                                
                                historyIndex--;
                                currentLine = commandHistory[historyIndex];
                                term.write(currentLine);
                            }
                        } else if (data[2] === 'B') { // Down arrow
                            if (historyIndex < commandHistory.length - 1) {
                                // 현재 라인 지우기
                                term.write('\\r$ ');
                                term.write(' '.repeat(currentLine.length));
                                term.write('\\r$ ');
                                
                                historyIndex++;
                                currentLine = commandHistory[historyIndex];
                                term.write(currentLine);
                            } else if (historyIndex === commandHistory.length - 1) {
                                // 현재 라인 지우기
                                term.write('\\r$ ');
                                term.write(' '.repeat(currentLine.length));
                                term.write('\\r$ ');
                                
                                historyIndex = commandHistory.length;
                                currentLine = '';
                            }
                        }
                    }
                } else if (code >= 32) { // 일반 문자
                    currentLine += data;
                    term.write(data);
                }
            });
            
            // 초기 프롬프트 표시
            term.write('🎯 WebUI 전용 xterm.js 터미널이 준비되었습니다!\\r\\n$ ');
        }
        
        function createTerminal() {
            initTerminal();
            vscode.postMessage({ command: 'createTerminal' });
            updateStatus('생성중...', 'pending');
        }
        
        function executeCommand(cmd) {
            if (!cmd.trim()) return;
            
            if (term) {
                // 터미널에 명령어 표시
                term.write('\\r\\n> ' + cmd + '\\r\\n');
                currentLine = '';
            }
            
            vscode.postMessage({ 
                command: 'executeCommand', 
                commandText: cmd
            });
        }
        
        function executeCustomCommand() {
            const input = document.getElementById('customCommand');
            const cmd = input.value.trim();
            if (cmd) {
                executeCommand(cmd);
                input.value = '';
            }
        }
        
        function handleCommandKey(event) {
            if (event.key === 'Enter') {
                executeCustomCommand();
            }
        }
        
        function clearTerminal() {
            if (term) {
                term.clear();
                term.write('$ ');
                currentLine = '';
            }
            vscode.postMessage({ command: 'clearTerminal' });
        }
        
        function showTerminal() {
            vscode.postMessage({ command: 'showTerminal' });
        }
        
        function hideTerminal() {
            vscode.postMessage({ command: 'hideTerminal' });
        }
        
        function checkStatus() {
            vscode.postMessage({ command: 'checkTerminalStatus' });
        }

        function terminateTerminal() {            
            vscode.postMessage({ command: 'terminateTerminal' });
            updateStatus('종료중...', 'pending');
            
            // 터미널 화면 정리
            if (term) {
                term.clear();
                term.write('🔄 터미널을 종료하고 있습니다...');
            }
            
            // 명령어 히스토리 초기화
            commandHistory = [];
            historyIndex = -1;
            currentLine = '';
            terminalReady = false;
        }
        
        function forceTerminateAll() {
            vscode.postMessage({ command: 'forceTerminateAll' });
            updateStatus('강제종료중...', 'pending');
            
            // 터미널 화면 정리
            if (term) {
                term.clear();
                term.write('🔄 모든 터미널을 강제 종료하고 있습니다...');
            }
        }

        function killProcess() {
            vscode.postMessage({ command: 'killProcess' });
        }

        function updateStatus(text, type) {
            const el = document.getElementById('terminalStatus');
            el.textContent = text;
            el.className = 'status ' + (type || '');
        }

        // 페이지 로드 후 즉시 한 번 초기화해도 됨(원하면 버튼으로만 제어 가능)

         window.addEventListener('message', event => {
            const msg = event.data;
            
            switch (msg.command) {
                case 'terminalReady':
                    terminalReady = true;
                    updateStatus('WebUI 활성', 'ready');
                    document.getElementById('terminalInfo').innerHTML = 
                        '✅ Pseudoterminal이 생성되었습니다! (' + msg.method + ')<br/>' +
                        '진짜 쉘의 모든 기능을 사용할 수 있으며, 출력은 오직 WebUI에서만 확인됩니다!';
                    break;
                    
                case 'terminalError':
                    updateStatus('오류', 'error');
                    document.getElementById('terminalInfo').innerHTML = 
                        '❌ 터미널 오류: ' + msg.error;
                    if (term) {
                        term.write('\\r\\n\\x1b[31m❌ 오류: ' + msg.error + '\\x1b[0m\\r\\n$ ');
                    }
                    break;
                    
                case 'commandStarted':
                    // 명령어 시작은 이미 executeCommand에서 처리됨
                    break;
                    
                case 'terminalOutput':
                    if (term) {
                        term.write(msg.data);
                    }
                    break;
                    
                case 'commandCompleted':
                    if (term) {
                        const exitMessage = msg.exitCode === 0 
                            ? '\\r\\n\\x1b[32m✅ 완료\\x1b[0m\\r\\n$ '
                            : '\\r\\n\\x1b[31m❌ 오류 (코드: ' + msg.exitCode + ')\\x1b[0m\\r\\n$ ';
                        term.write(exitMessage);
                        currentLine = '';
                    }
                    break;
                    
                case 'clearWebTerminal':
                    if (term) {
                        term.clear();
                        term.write('$ ');
                        currentLine = '';
                    }
                    break;
                    
                case 'terminalTerminated':
                    terminalReady = false;
                    updateStatus('종료됨', 'error');
                    document.getElementById('terminalInfo').innerHTML = 
                        '🔄 터미널이 완전히 종료되었습니다.<br/>' +
                        '새 터미널을 생성하려면 "터미널 생성" 버튼을 클릭하세요.';
                    
                    // 터미널 화면에 종료 메시지 표시
                    if (term) {
                        term.clear();
                        term.write('\\r\\n\\x1b[32m✅ 터미널이 성공적으로 종료되었습니다.\\x1b[0m\\r\\n');
                        term.write('\\x1b[36m터미널 탭이 닫혔습니다. 새 터미널을 시작하려면 "터미널 생성" 버튼을 클릭하세요.\\x1b[0m\\r\\n');
                    }
                    break;
                    
                case 'allTerminalsTerminated':
                    terminalReady = false;
                    updateStatus('모두 종료됨', 'error');
                    document.getElementById('terminalInfo').innerHTML = 
                        '🔄 모든 Code Assistant 터미널이 강제로 종료되었습니다.<br/>' +
                        '새 터미널을 생성하려면 "터미널 생성" 버튼을 클릭하세요.';
                    
                    if (term) {
                        term.clear();
                        term.write('\\r\\n\\x1b[32m✅ 모든 터미널이 강제로 종료되었습니다.\\x1b[0m\\r\\n');
                        term.write('\\x1b[36m새 터미널을 시작하려면 "터미널 생성" 버튼을 클릭하세요.\\x1b[0m\\r\\n');
                    }
                    break;
                    
                case 'processKilled':
                    // 프로세스 강제 종료 완료 알림은 이미 서버에서 처리됨
                    break;
                    
                case 'terminalStatus':
                    updateStatus(msg.isActive ? 'WebUI 활성' : '비활성', msg.isActive ? 'ready' : 'error');
                    document.getElementById('terminalInfo').innerHTML = 
                        '📊 터미널 상태: ' + (msg.isActive ? '활성' : '비활성') + '<br/>' +
                        '모드: ' + (msg.mode || 'webui-only') + '<br/>' +
                        'VS Code 터미널 수: ' + msg.terminalCount + '개 (출력 없음)';
                    break;
            }
        });
        
        // 페이지 로드 시 터미널 초기화
        document.addEventListener('DOMContentLoaded', () => {
            setTimeout(() => {
                createTerminal();
            }, 500);
        });
    </script>
</body>
</html>`;
}

export function deactivate() {}