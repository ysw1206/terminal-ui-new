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
                writeEmitter?.fire('\x1b[36m현재 디렉토리: \x1b[0m' + process.cwd() + '\r\n');
                writeEmitter?.fire('\x1b[33m$ \x1b[0m');
                
                // WebUI에 터미널 준비 알림
                webviewPanel?.webview.postMessage({
                    command: 'terminalOutput',
                    data: '터미널이 준비되었습니다!\n'
                });
            },
            
            close() {
                if (currentProcess) {
                    currentProcess.kill();
                    currentProcess = null;
                }
            },
            
            handleInput(data: string) {
                // 사용자가 터미널에 직접 입력하는 경우 처리
                if (data === '\r') { // Enter 키
                    writeEmitter?.fire('\r\n');
                    writeEmitter?.fire('\x1b[33m$ \x1b[0m');
                } else {
                    writeEmitter?.fire(data);
                }
            }
        };

        terminal = vscode.window.createTerminal({ 
            name: 'Code Assistant Terminal', 
            pty: pty
        });

        return terminal;
    }

    // 명령어 실행 함수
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

            // 명령어 표시
            writeEmitter.fire('\x1b[36m> ' + command + '\x1b[0m\r\n');
            
            // WebUI에 명령어 실행 시작 알림
            webviewPanel?.webview.postMessage({
                command: 'commandStarted',
                commandText: command
            });

            // 쉘에서 명령어 실행
            const shell = os.platform() === 'win32' ? 'cmd.exe' : '/bin/bash';
            const args = os.platform() === 'win32' ? ['/c', command] : ['-c', command];
            
            currentProcess = spawn(shell, args, {
                cwd: process.cwd(),
                env: process.env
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
                    data: text
                });
            });

            currentProcess.stderr?.on('data', (data: Buffer) => {
                const text = data.toString();
                outputData += text;
                
                // 에러 출력을 빨간색으로 표시
                writeEmitter?.fire('\x1b[31m' + text.replace(/\n/g, '\r\n') + '\x1b[0m');
                
                // WebUI에 에러 출력 전송
                webviewPanel?.webview.postMessage({
                    command: 'terminalOutput',
                    data: text,
                    isError: true
                });
            });

            currentProcess.on('close', (code) => {
                currentProcess = null;
                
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

                case 'clearTerminal':
                    if (writeEmitter) {
                        writeEmitter.fire('\x1b[2J\x1b[H'); // 터미널 클리어
                        writeEmitter.fire('\x1b[33m$ \x1b[0m');
                    }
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
    <style>
        body { 
            font-family: var(--vscode-font-family); 
            color: var(--vscode-foreground);
            background: var(--vscode-editor-background);
            padding: 20px;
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
        .terminal-output {
            background: var(--vscode-terminal-background, #1e1e1e);
            color: var(--vscode-terminal-foreground, #cccccc);
            padding: 15px;
            margin: 10px 0;
            border-radius: 4px;
            font-family: 'Courier New', monospace;
            font-size: 14px;
            white-space: pre-wrap;
            max-height: 400px;
            overflow-y: auto;
            border: 1px solid var(--vscode-panel-border);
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
        .error-text {
            color: #ff6b6b;
        }
        .success-text {
            color: #51cf66;
        }
    </style>
</head>
<body>
    <h1>🚀 Code Assistant Terminal</h1>
    
    <div class="card">
        <h2>📟 Pseudoterminal 제어</h2>
        <p>입출력이 완전히 제어되는 터미널로 실행 결과를 WebUI에서 확인할 수 있습니다!</p>
        
        <button onclick="createTerminal()">터미널 생성</button>
        <button onclick="showTerminal()" id="showBtn">터미널 보기</button>
        <button onclick="hideTerminal()" id="hideBtn">터미널 숨기기</button>
        <button onclick="clearTerminal()" id="clearBtn">터미널 지우기</button>
        <button onclick="checkStatus()" id="statusBtn">상태 확인</button>
        <span id="terminalStatus" class="status">대기중</span>
        
        <div class="terminal-info" id="terminalInfo">
            "터미널 생성" 버튼을 클릭하면 Pseudoterminal이 생성됩니다.<br/>
            명령어 실행 결과가 실시간으로 아래 출력창에 표시됩니다.
        </div>
    </div>
    
    <div class="card">
        <h2>🔧 빠른 명령어</h2>
        <p>버튼을 클릭하면 명령어가 실행되고 결과가 실시간으로 표시됩니다.</p>
        <div class="button-group">
            <button onclick="executeCommand('ls -la')" class="cmd-btn">ls -la</button>
            <button onclick="executeCommand('pwd')" class="cmd-btn">pwd</button>
            <button onclick="executeCommand('whoami')" class="cmd-btn">whoami</button>
            <button onclick="executeCommand('date')" class="cmd-btn">날짜</button>
            <button onclick="executeCommand('ps aux | head -10')" class="cmd-btn">프로세스 목록</button>
            <button onclick="executeCommand('df -h')" class="cmd-btn">디스크 용량</button>
            <button onclick="executeCommand('top -l 1 | head -20')" class="cmd-btn">시스템 상태</button>
            <button onclick="executeCommand('echo \"Hello from Code Assistant!\"')" class="cmd-btn">테스트 출력</button>
        </div>
        
        <div style="margin-top: 15px;">
            <input id="customCommand" placeholder="사용자 정의 명령어 입력" onkeypress="handleCommandKey(event)">
            <button onclick="executeCustomCommand()">실행</button>
        </div>
    </div>
    
    <div class="card">
        <h2>📺 실시간 출력</h2>
        <div class="terminal-output" id="terminalOutput">명령어 실행 결과가 여기에 실시간으로 표시됩니다...</div>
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
        
        function createTerminal() {
            vscode.postMessage({ command: 'createTerminal' });
            updateStatus('생성중...', 'pending');
        }
        
        function executeCommand(cmd) {
            if (!cmd.trim()) return;
            
            vscode.postMessage({ 
                command: 'executeCommand', 
                commandText: cmd
            });
            
            // 출력창에 명령어 표시
            appendToOutput(\`\$ \${cmd}\`, false);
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
            vscode.postMessage({ command: 'clearTerminal' });
            document.getElementById('terminalOutput').textContent = '';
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
        
        function updateStatus(message, type) {
            const statusEl = document.getElementById('terminalStatus');
            statusEl.textContent = message;
            statusEl.className = \`status \${type}\`;
        }
        
        function appendToOutput(text, isError = false) {
            const outputEl = document.getElementById('terminalOutput');
            const span = document.createElement('span');
            span.textContent = text;
            if (isError) {
                span.className = 'error-text';
            }
            outputEl.appendChild(span);
            outputEl.appendChild(document.createTextNode('\\n'));
            outputEl.scrollTop = outputEl.scrollHeight;
        }
        
        window.addEventListener('message', event => {
            const msg = event.data;
            
            switch (msg.command) {
                case 'terminalReady':
                    terminalReady = true;
                    updateStatus('활성', 'ready');
                    document.getElementById('terminalInfo').innerHTML = 
                        \`✅ Pseudoterminal이 생성되었습니다! (\${msg.method})<br/>
                        이제 명령어를 실행하면 결과가 실시간으로 표시됩니다!\`;
                    break;
                    
                case 'terminalError':
                    updateStatus('오류', 'error');
                    document.getElementById('terminalInfo').innerHTML = 
                        \`❌ 터미널 오류: \${msg.error}\`;
                    break;
                    
                case 'commandStarted':
                    appendToOutput(\`> \${msg.commandText}\`, false);
                    break;
                    
                case 'terminalOutput':
                    appendToOutput(msg.data, msg.isError || false);
                    break;
                    
                case 'commandCompleted':
                    const exitMessage = msg.exitCode === 0 
                        ? \`✅ 명령어 완료 (종료 코드: \${msg.exitCode})\`
                        : \`❌ 명령어 완료 (종료 코드: \${msg.exitCode})\`;
                    appendToOutput(exitMessage, msg.exitCode !== 0);
                    break;
                    
                case 'terminalStatus':
                    updateStatus(msg.isActive ? '활성' : '비활성', msg.isActive ? 'ready' : 'error');
                    document.getElementById('terminalInfo').innerHTML = 
                        \`📊 터미널 상태: \${msg.isActive ? '활성' : '비활성'}<br/>
                        현재 열린 터미널 수: \${msg.terminalCount}개\`;
                    break;
            }
        });
        
        // 페이지 로드 시 터미널 상태 확인
        setTimeout(checkStatus, 500);
    </script>
</body>
</html>`;
}

export function deactivate() {}