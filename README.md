# VS Code Extension 웹뷰 샘플

VS Code Extension에서 웹페이지를 띄우는 기본 샘플 프로젝트입니다.

## 기능

- ✅ 웹뷰 패널 생성
- ✅ VS Code와 웹뷰 간 메시지 통신
- ✅ VS Code 테마 적용 (다크/라이트 모드 자동 지원)
- ✅ 터미널 시뮬레이션 UI
- ✅ 입력 폼 및 버튼 인터랙션
- ✅ 개발 환경 테스트 기능

## 사용 방법

1. 의존성 설치:
   ```bash
   npm install
   ```

2. 컴파일:
   ```bash
   npm run compile
   ```

3. F5를 눌러 Extension Development Host 실행

4. 명령 팔레트(Cmd+Shift+P)에서 "Open Sample Webview" 명령 실행

## 확장 가능한 기능

- Node.js child_process를 통한 실제 터미널 실행
- Socket.io를 통한 실시간 통신
- 파일 시스템 접근
- Git 연동
- 외부 API 호출

## 파일 구조

```
vscode-webview-sample/
├── src/
│   └── extension.ts          # 메인 extension 로직
├── .vscode/
│   ├── launch.json           # 디버깅 설정
│   └── tasks.json           # 빌드 태스크
├── package.json             # Extension 메타데이터
├── tsconfig.json           # TypeScript 설정
└── README.md               # 이 파일
```
