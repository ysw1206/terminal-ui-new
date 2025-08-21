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

    // Pseudoterminal 생성 함수
    function createPseudoterminal(): vscode.Terminal {
        if (terminal) {
            return terminal;
        }

        writeEmitter = new vscode.EventEmitter<string>();
        
        const pty: vscode.Pseudoterminal = {
            onDidWrite: writeEmitter.event,
            
            open() {
                writeEmitter?.fire('\x1b[32m터미널이 준비되었습니다!\x1b[0m\r\n');
                writeEmitter?.fire('\x1b[36m현재 디렉토리: \x1b[0m' + currentDirectory + '\r\n');
                writeEmitter?.fire('\x1b[33m$ \x1b[0m');
                
                // WebUI에 터미널 준비 알림
                webviewPanel?.webview.postMessage({
                    command: 'terminalOutput',
                    data: '터미널이 준비되었습니다!\r\n현재 디렉토리: ' + currentDirectory + '\r\n$ '
                });
            },
            
            close() {
                if (currentProcess) {
                    currentProcess.kill();
                    currentProcess = null;
                }
            },
            
            handleInput(data: string) {
                // WebUI 터미널에서 입력된 데이터를 처리
                webviewPanel?.webview.postMessage({
                    command: 'terminalInput',
                    data: data
                });
            }
        };

        terminal = vscode.window.createTerminal({ 
            name: 'Code Assistant Terminal', 
            pty: pty
        });

        return terminal;
    }

    // 명령어 실행 함수 수정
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

            // 명령어 표시
            writeEmitter.fire('\x1b[36m> ' + command + '\x1b[0m\r\n');
            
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
                
                // 터미널에 출력
                writeEmitter?.fire(text.replace(/\n/g, '\r\n'));
                
                // WebUI에 실시간 출력 전송
                webviewPanel?.webview.postMessage({
                    command: 'terminalOutput',
                    data: text.replace(/\n/g, '\r\n')
                });
            });

            currentProcess.stderr?.on('data', (data: Buffer) => {
                const text = data.toString();
                outputData += text;
                
                // 에러 출력을 빨간색으로 표시
                const errorText = '\x1b[31m' + text.replace(/\n/g, '\r\n') + '\x1b[0m';
                writeEmitter?.fire(errorText);
                
                // WebUI에 에러 출력 전송
                webviewPanel?.webview.postMessage({
                    command: 'terminalOutput',
                    data: errorText
                });
            });

            currentProcess.on('close', (code) => {
                currentProcess = null;
                
                console.log(`🔍 Command "${command}" finished with exit code: ${code}`);
                
                // 종료 상태 표시
                const exitMessage = code === 0 
                    ? '\x1b[32m✅ 명령어가 성공적으로 완료되었습니다.\x1b[0m' 
                    : `\x1b[31m❌ 명령어가 종료 코드 ${code}로 완료되었습니다.\x1b[0m`;
                
                writeEmitter?.fire(exitMessage + '\r\n');
                writeEmitter?.fire('\x1b[33m$ \x1b[0m');
                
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
                
                const errorMessage = `\x1b[31m❌ 명령어 실행 오류: ${error.message}\x1b[0m\r\n`;
                writeEmitter?.fire(errorMessage);
                writeEmitter?.fire('\x1b[33m$ \x1b[0m');
                
                // WebUI에 에러 알림
                webviewPanel?.webview.postMessage({
                    command: 'terminalError',
                    error: error.message
                });

                reject(error);
            });
        });
    }

    const disposable = vscode.commands.registerCommand('vscode-webview-sample.openWebview', () => {
        const panel = vscode.window.createWebviewPanel(
            'sampleWebview',
            'Code Assistant Terminal', 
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
                        //activeTerminal.show();

                        panel.webview.postMessage({
                            command: 'terminalReady',
                            method: 'Pseudoterminal'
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
                        //terminal.show();
                        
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
                    if (writeEmitter) {
                        writeEmitter.fire('\x1b[2J\x1b[H'); // 터미널 클리어
                        writeEmitter.fire('\x1b[33m$ \x1b[0m');
                    }
                    // WebUI 터미널도 클리어
                    panel.webview.postMessage({
                        command: 'clearWebTerminal'
                    });
                    break;

                case 'showTerminal':
                    if (terminal) {
                        //terminal.show();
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
                        terminalCount: activeTerminals.length
                    });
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
            height: 400px;
            overflow: hidden;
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
    </style>
</head>
<body>
    <h1>🚀 Code Assistant Terminal</h1>
    
    <div class="card">
        <h2>📟 Pseudoterminal 제어</h2>
        <p>xterm.js를 사용한 실제 터미널 환경에서 명령어를 입력하고 실행할 수 있습니다!</p>
        
        <div class="terminal-controls">
            <button onclick="createTerminal()">터미널 생성</button>
            <button onclick="clearTerminal()" id="clearBtn">터미널 지우기</button>
            <button onclick="checkStatus()" id="statusBtn">상태 확인</button>
            <span id="terminalStatus" class="status">대기중</span>
        </div>
        
        <div class="terminal-info" id="terminalInfo">
            "터미널 생성" 버튼을 클릭하면 터미널이 생성됩니다.<br/>
            터미널에서 직접 명령어를 입력하거나 아래 버튼들을 사용할 수 있습니다.
        </div>
    </div>
    
    <div class="card">
        <h2>🖥️ 터미널</h2>
        <div class="terminal-container">
            <div id="terminal"></div>
        </div>
    </div>
    
    <div class="card">
        <h2>🔧 빠른 명령어</h2>
        <p>버튼을 클릭하면 터미널에서 명령어가 실행됩니다.</p>
        <div class="button-group">
            <button onclick="executeCommand('ls -la')" class="cmd-btn">ls -la</button>
            <button onclick="executeCommand('pwd')" class="cmd-btn">pwd</button>
            <button onclick="executeCommand('whoami')" class="cmd-btn">whoami</button>
            <button onclick="executeCommand('date')" class="cmd-btn">날짜</button>
            <button onclick="executeCommand('ps aux | head -10')" class="cmd-btn">프로세스 목록</button>
            <button onclick="executeCommand('df -h')" class="cmd-btn">디스크 용량</button>
            <button onclick="executeCommand('top -l 1 | head -20')" class="cmd-btn">시스템 상태</button>
            <button onclick="executeCommand('echo \"Hello from xterm.js!\"')" class="cmd-btn">테스트 출력</button>
            <button onclick="executeCommand('echo $PATH')" class="cmd-btn">PATH 확인</button>
            <button onclick="executeCommand('which pwd')" class="cmd-btn">pwd 위치</button>
            <button onclick="executeCommand('/bin/pwd')" class="cmd-btn">/bin/pwd</button>
            <button onclick="executeCommand('env | grep PATH')" class="cmd-btn">환경변수</button>
        </div>
        
        <div style="margin-top: 15px;">
            <input id="customCommand" placeholder="사용자 정의 명령어 입력" onkeypress="handleCommandKey(event)">
            <button onclick="executeCustomCommand()">실행</button>
        </div>
    </div>
    
    <div class="card">
        <h2>📁 디렉토리 이동</h2>
        <div class="button-group">
            <button onclick="executeCommand('cd ~ && pwd')" class="cmd-btn">홈으로</button>
            <button onclick="executeCommand('cd /tmp && pwd')" class="cmd-btn">/tmp</button>
            <button onclick="executeCommand('cd .. && pwd')" class="cmd-btn">상위 폴더</button>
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
            term.open(document.getElementById('terminal'));
            fitAddon.fit();
            
            // 터미널 리사이즈 처리
            window.addEventListener('resize', () => {
                if (fitAddon) {
                    fitAddon.fit();
                }
            });
            
            // 사용자 입력 처리
            term.onData(data => {
                const code = data.charCodeAt(0);
                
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
                    console.log('Current line:', currentLine); // 디버깅용
                }
            });
            
            // 초기 프롬프트 표시
            term.write('xterm.js 터미널이 준비되었습니다!\\r\\n$ ');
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
        
        function checkStatus() {
            vscode.postMessage({ command: 'checkTerminalStatus' });
        }
        
        function updateStatus(message, type) {
            const statusEl = document.getElementById('terminalStatus');
            statusEl.textContent = message;
            statusEl.className = \`status \${type}\`;
        }
        
        window.addEventListener('message', event => {
            const msg = event.data;
            
            switch (msg.command) {
                case 'terminalReady':
                    terminalReady = true;
                    updateStatus('활성', 'ready');
                    document.getElementById('terminalInfo').innerHTML = 
                        \`✅ Pseudoterminal이 생성되었습니다! (\${msg.method})<br/>
                        터미널에서 직접 명령어를 입력하거나 아래 버튼들을 사용할 수 있습니다!\`;
                    break;
                    
                case 'terminalError':
                    updateStatus('오류', 'error');
                    document.getElementById('terminalInfo').innerHTML = 
                        \`❌ 터미널 오류: \${msg.error}\`;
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
                            : \`\\r\\n\\x1b[31m❌ 오류 (코드: \${msg.exitCode})\\x1b[0m\\r\\n$ \`;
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
                    
                case 'terminalStatus':
                    updateStatus(msg.isActive ? '활성' : '비활성', msg.isActive ? 'ready' : 'error');
                    document.getElementById('terminalInfo').innerHTML = 
                        \`📊 터미널 상태: \${msg.isActive ? '활성' : '비활성'}<br/>
                        현재 열린 터미널 수: \${msg.terminalCount}개\`;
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