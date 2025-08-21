import * as vscode from 'vscode';
import * as os from 'os';

console.log('🔍 Extension loading started...');

export function activate(context: vscode.ExtensionContext) {
    console.log('🚀 Extension activated!');

    let terminal: vscode.Terminal | null = null;
    let terminalName = 'Extension Terminal';

    // 터미널이 닫혔을 때 감지하는 이벤트 리스너
    const terminalCloseListener = vscode.window.onDidCloseTerminal((closedTerminal) => {
        if (terminal && closedTerminal === terminal) {
            console.log('🔄 Terminal was closed, resetting reference');
            terminal = null;
        }
    });

    // 기존 터미널이 있는지 확인하고 재사용하는 함수
    function ensureTerminal(): vscode.Terminal {
        // 기존 터미널이 있고 아직 살아있는지 확인
        if (terminal) {
            // VS Code API로 터미널이 아직 활성 상태인지 확인
            const activeTerminals = vscode.window.terminals;
            const isStillActive = activeTerminals.includes(terminal);
            
            if (isStillActive) {
                console.log('✅ Reusing existing terminal');
                return terminal;
            } else {
                console.log('🔄 Previous terminal was closed, creating new one');
                terminal = null;
            }
        }

        // 새 터미널 생성
        console.log('🔍 Creating new VS Code Terminal...');
        terminal = vscode.window.createTerminal({
            name: terminalName,
            cwd: os.homedir()
        });

        console.log('✅ New VS Code Terminal created');
        return terminal;
    }

    const disposable = vscode.commands.registerCommand('vscode-webview-sample.openWebview', () => {
        const panel = vscode.window.createWebviewPanel(
            'sampleWebview',
            'Sample Webview', 
            vscode.ViewColumn.One,
            { enableScripts: true }
        );

        panel.webview.html = getWebviewContent();

        panel.webview.onDidReceiveMessage(async message => {
            switch (message.command) {
                case 'createTerminal':
                    try {
                        const activeTerminal = ensureTerminal();
                        
                        // 터미널 표시
                        activeTerminal.show();

                        panel.webview.postMessage({
                            command: 'terminalReady',
                            method: 'VS Code Built-in Terminal',
                            isNew: !terminal || terminal === activeTerminal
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
                    console.log(`🔍 Executing command: ${message.commandText}`);
                    try {
                        const activeTerminal = ensureTerminal();
                        
                        // 터미널을 먼저 보이게 하고 포커스
                        activeTerminal.show();
                        
                        // 짧은 지연 후 명령어 전송 (터미널이 완전히 로드되도록)
                        setTimeout(() => {
                            activeTerminal.sendText(message.commandText, true); // true = 자동으로 Enter 입력
                        }, 100);
                        
                        panel.webview.postMessage({
                            command: 'commandSent',
                            executedCommand: message.commandText
                        });
                    } catch (error: any) {
                        console.error('❌ Command execution failed:', error);
                        panel.webview.postMessage({
                            command: 'terminalError',
                            error: error?.message || 'Failed to execute command'
                        });
                    }
                    break;

                case 'sendText':
                    if (message.text) {
                        try {
                            const activeTerminal = ensureTerminal();
                            activeTerminal.show();
                            setTimeout(() => {
                                activeTerminal.sendText(message.text, message.addNewLine !== false);
                            }, 100);
                        } catch (error: any) {
                            console.error('❌ Send text failed:', error);
                        }
                    }
                    break;

                case 'testNodeVersion':
                    panel.webview.postMessage({
                        command: 'environmentResult',
                        result: `Node.js ${process.version} (VS Code Extension Host)`
                    });
                    break;

                case 'showTerminal':
                    if (terminal) {
                        terminal.show();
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

        // 패널이 닫힐 때는 터미널을 유지 (사용자가 직접 닫을 수 있도록)
        panel.onDidDispose(() => {
            console.log('📱 Webview panel disposed');
            // 터미널은 유지하고 참조만 해제하지 않음 - 사용자가 원할 때 재사용 가능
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
        #result {
            margin: 10px 0;
            padding: 10px;
            background: var(--vscode-textCodeBlock-background);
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
    </style>
</head>
<body>
    <h1>🚀 VS Code Extension 간편 터미널</h1>
    
        <div class="card">
        <h2>📟 VS Code 통합 터미널</h2>
        <p>VS Code의 기본 터미널 기능을 사용 - 하나의 세션으로 관리됩니다!</p>
        
        <button onclick="createTerminal()">터미널 열기/확인</button>
        <button onclick="showTerminal()" id="showBtn">터미널 보기</button>
        <button onclick="hideTerminal()" id="hideBtn">터미널 숨기기</button>
        <button onclick="checkStatus()" id="statusBtn">상태 확인</button>
        <span id="terminalStatus" class="status">대기중</span>
        
        <div class="terminal-info" id="terminalInfo">
            "터미널 열기/확인" 버튼을 클릭하면 VS Code 하단에 터미널이 열립니다.<br/>
            이미 터미널이 있다면 기존 터미널을 재사용합니다.
        </div>
    </div>
    
    <div class="card">
        <h2>🔧 빠른 명령어</h2>
        <p>버튼을 클릭하면 터미널에 명령어가 입력되고 자동으로 실행됩니다.</p>
        <div class="button-group">
            <button onclick="executeCommand('ls -la')" class="cmd-btn">ls -la</button>
            <button onclick="executeCommand('pwd')" class="cmd-btn">pwd</button>
            <button onclick="executeCommand('whoami')" class="cmd-btn">whoami</button>
            <button onclick="executeCommand('date')" class="cmd-btn">날짜</button>
            <button onclick="executeCommand('ps aux | head -10')" class="cmd-btn">프로세스 목록</button>
            <button onclick="executeCommand('df -h')" class="cmd-btn">디스크 용량</button>
            <button onclick="executeCommand('top -l 1 | head -20')" class="cmd-btn">시스템 상태</button>
            <button onclick="executeCommand('clear')" class="cmd-btn">화면 지우기</button>
        </div>
        
        <div style="margin-top: 15px;">
            <input id="customCommand" placeholder="사용자 정의 명령어 입력" onkeypress="handleCommandKey(event)">
            <button onclick="executeCustomCommand()">실행</button>
        </div>
        
        <div style="margin-top: 10px;">
            <small>💡 팁: 명령어 버튼을 클릭하면 터미널에 바로 입력되고 실행됩니다!</small>
        </div>
    </div>
    
    <div class="card">
        <h2>📁 디렉토리 이동</h2>
        <div class="button-group">
            <button onclick="executeCommand('cd ~')" class="cmd-btn">홈으로</button>
            <button onclick="executeCommand('cd /tmp')" class="cmd-btn">/tmp</button>
            <button onclick="executeCommand('cd ..')" class="cmd-btn">상위 폴더</button>
        </div>
    </div>
    
    <div class="card">
        <h2>🔍 환경 정보</h2>
        <button onclick="testNode()">Node.js 버전</button>
        <button onclick="executeCommand('echo $SHELL')" class="cmd-btn">셸 정보</button>
        <button onclick="executeCommand('uname -a')" class="cmd-btn">시스템 정보</button>
        <div id="result">결과가 여기에 표시됩니다</div>
    </div>

    <script>
        const vscode = acquireVsCodeApi();
        let terminalReady = false;
        
        function createTerminal() {
            vscode.postMessage({ command: 'createTerminal' });
            updateStatus('확인중...', 'pending');
        }
        
        function executeCommand(cmd) {
            // 터미널이 없어도 자동으로 생성하고 명령어 실행
            vscode.postMessage({ 
                command: 'executeCommand', 
                commandText: cmd
            });
            document.getElementById('terminalInfo').innerHTML = 
                \`⚡ 명령어 실행: <code>\${cmd}</code><br/>터미널에서 자동으로 실행됩니다.\`;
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
        
        function showTerminal() {
            vscode.postMessage({ command: 'showTerminal' });
        }
        
        function hideTerminal() {
            vscode.postMessage({ command: 'hideTerminal' });
        }
        
        function checkStatus() {
            vscode.postMessage({ command: 'checkTerminalStatus' });
        }
        
        function testNode() {
            vscode.postMessage({ command: 'testNodeVersion' });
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
                        \`✅ 터미널이 준비되었습니다! (\${msg.method})<br/>
                        \${msg.isNew ? '새 터미널이 생성되었습니다.' : '기존 터미널을 재사용합니다.'}<br/>
                        이제 명령어 버튼을 클릭하면 터미널에서 바로 실행됩니다!\`;
                    break;
                case 'terminalError':
                    updateStatus('오류', 'error');
                    document.getElementById('terminalInfo').innerHTML = 
                        \`❌ 터미널 오류: \${msg.error}\`;
                    break;
                case 'commandSent':
                    document.getElementById('terminalInfo').innerHTML = 
                        \`✅ 명령어 전송: <code>\${msg.executedCommand}</code><br/>터미널에서 실행 결과를 확인하세요.\`;
                    break;
                case 'terminalStatus':
                    updateStatus(msg.isActive ? '활성' : '비활성', msg.isActive ? 'ready' : 'error');
                    document.getElementById('terminalInfo').innerHTML = 
                        \`📊 터미널 상태: \${msg.isActive ? '활성' : '비활성'}<br/>
                        현재 열린 터미널 수: \${msg.terminalCount}개\`;
                    break;
                case 'environmentResult':
                    document.getElementById('result').innerHTML = msg.result;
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