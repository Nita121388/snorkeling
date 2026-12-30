<p align="center">
  <a href="https://github.com/Nita121388/snorkeling">
	<picture>
		<source media="(prefers-color-scheme: dark)" srcset="./assets/snorkeling-icon.svg">
		<source media="(prefers-color-scheme: light)" srcset="./assets/snorkeling-icon.svg">
		<img alt="Snorkeling Logo" src="./assets/snorkeling-icon.svg" width="220">
	</picture>
  </a>
  <br/>
</p>

# Snorkeling (Wave 기반)

<div align="center">

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [한국어](README.ko.md)

</div>

[![FOSSA Status](https://app.fossa.com/api/projects/git%2Bgithub.com%2Fwavetermdev%2Fwaveterm.svg?type=shield)](https://app.fossa.com/projects/git%2Bgithub.com%2Fwavetermdev%2Fwaveterm?ref=badge_shield)

> 이 문서는 커뮤니티 한국어 번역본입니다. 최신 원문은 [README.md](README.md)에서 확인하세요.

## Snorkeling 커스텀 개발 하이라이트

- 이 저장소는 상류 `wavetermdev/waveterm`를 기반으로 지속 커스터마이징되며, 주 개발 브랜치는 `main`(기본 브랜치)입니다. 보관 브랜치: `archive/upstream-main`(상류 미러), `archive/refactor-snorkeling`(레거시 개발 라인). 상류 동기화는 `upstream` remote를 통해 이루어집니다.
- 제품 목표: 핵심 워크플로(열기, 편집, 비교, 커밋, Agent 실행)는 가능한 한 터미널 안에서 끝내기.
- 브랜드 리소스: Snorkeling 아이콘은 Twemoji 스노클(`🤿`, `1f93f`)을 사용하며, 저장소 원본은 [`assets/snorkeling-icon.svg`](./assets/snorkeling-icon.svg)입니다.

**Agent 워크플로**

- 오른쪽 사이드바의 독립 `Agent` 진입점. 실행은 터미널 컨텍스트와 포커스된 Files 경로를 함께 고려합니다 — 일치하면 자동 실행, 불일치하면 선택기를 엽니다.
- Agent 프로필 설정(`agent:defaultprofile`, `agent:profiles`)과 세션 자동 재개 지원.
- 외부 Agent 제어면: `wsh` CLI와 MCP 도구로 launch/send/resume이 가능하며, observe/data 스코프 모델이 기본 거부·명시적 화이트리스트 권한으로 제어합니다.
- Hero Bot(듀얼 모드): `pkg/agentrun` 기반의 상시 무헤드 대화 드로어로, 3단계 연속성(웜 재사용 -> 콜드 세션 재개 -> CHARTER+다이제스트 복원)을 지원하며 `AgentResumeCommand`로 원클릭 대화형 TUI 블록으로 업그레이드할 수 있습니다 (`pkg/hero/thread.go`, `frontend/app/view/hero/hero-bot-chat.tsx`).
- 연합 데이터 기반 Hub: CommonText 내부 다중 뷰 Hub(라운드테이블 승인 데스크, 승인 목록, 프로젝트 간 인박스, 노트, Hero Studio, 소스)로, 외부 프로젝트의 `INBOX.md`를 소유하지 않은 채 조회하고 해시 잠금 방식의 제자리 쓰기 되돌림, `schema_mount` 승인 게이트 강제, 핑퐁 방지 쿨다운을 적용한 Hero 웨이크업을 수행합니다 (`pkg/hub`, `frontend/app/commontext/hub/`).
- 외부 플러그인 체계: Manifest v1, 설치 단위 신뢰 게이트, ACP sidecar 라이프사이클을 갖춘 agent 플러그인과 무설정 예제 루프 `echo-acp` 포함 (`pkg/agentplugin/manifest.go`, `pkg/agentplugin/trust.go`, `pkg/agentplugin/acp_sidecar.go`).
- Hook 엔진: 선언적 워크플로 규칙 + 설정 페이지의 '플러그인 & Hook 센터' (`pkg/agenthook/workflow_runner.go`, `frontend/app/view/waveconfig/agentpluginshooks/plugins-tab.tsx`).
- 휴먼 인 더 루프 승인: agent가 만든 CommonText 카드에 Pending review 배지가 붙고 승인 후에만 동기화되며, agent AskUser 권한 요청은 라운드테이블 승인 데스크에 올라가 승인/거절이 양방향으로 기록됩니다 (`pkg/commontextstore`, `pkg/hub/adapter_askuser.go`).
- 선언적 `hub:views` 데이터 뷰: 마운트 전 검토, 데스크톱 UI에서만 승인 가능 — agent 자체 확인 불가 (`pkg/hub/views.go`).
- 내장 모닝 브리프 Hero: 06:50 일일 크로스 저장소 펄스 템플릿, `wsh hero morning-brief install`로 설치 (`pkg/hero/morningbrief.go`).

**AI Sessions**

- 오른쪽 사이드바의 독립 `Sessions` 진입점에서 로컬 Codex, Claude Code, OpenCode, Pi 대화 기록을 탐색하며, 설정으로 선언된 SQLite provider도 지원합니다.
- 검색, 소스 필터, 최신/오래된순 정렬, 대화 아웃라인, 노트, 표시, 삭제 확인, 세션 재개 지원.
- 검색은 타임스탬프(ISO 8601 / epoch 접두사)도 매칭하며, 세션 오버뷰 타임라인은 working 구간을 단계(사고 / 셸 명령 / 승인 대기)별로 색상화합니다.
- 세션 검색은 `-tags sqlite_fts5`로 빌드 시 FTS5 trigram 사전 필터를 선택적으로 사용할 수 있으며, 기본 빌드는 기존 스캔 경로로 자동 폴백되어 동작이 변하지 않습니다 (`pkg/aisessions/fts5_index.go`).
- 설정 '데이터 위치' 유지 관리: 사용량 표시 + 세션 인덱스 원클릭 VACUUM (테스트 인덱스에서 -44% 실측) (`pkg/wshrpc/wshserver/session_commands.go`).
- 현재 범위는 로컬 세션 파일뿐이며, 원격 호스트 세션 탐색은 향후 확장 방향입니다.

**파일 및 버전 관리**

- 방향성 있는 열기 대상(`🧭`, `←`, `→`, `↑`, `↓`)으로 파일/폴더를 대상 블록에 열 수 있습니다.
- 편집기와 Diff 뷰의 `🪧 Copy Context`(절대 경로 + 줄번호 + 스니펫); Files 컨텍스트 메뉴의 `Open VS Code Here`(로컬 연결).
- 독립 `VCS`, `File History`, `File Diff` 블록: 나란히/인라인 시각 Diff, 히스토리에서 바로 Diff 열기, 저장소 경로/링크 복사 및 원격 저장소 열기.

**입력 및 사용성**

- IME 조합 가드가 `keyutil`로 통합되어 입력 전반에 적용되어, 조합 중 키 입력이 더 이상 무시되지 않습니다.
- `Move Tab to New Window`(현재 탭을 새 창으로 분리) 지원.

**성능 및 안정성**

- 엔트리 청크 레이아웃: Monaco/shiki가 엔트리 정적 클로저에서 분리(31.52MB → 10.62MB), 무거운 뷰는 지연 로딩.
- 디렉터리 목록 가상화, 터미널 핫 업데이트 경로 축소, 숨김 타이머 슬립.
- AI Sessions SQLite 인덱스 재정비: 중복 인덱스 삭제, user 인덱스 부분 인덱스화(약 -95%), 전문 검색은 첫 히트에서 스캔 중단.
- 백엔드 CPU 절감: 구독자가 없으면 sysinfo 수집 중단, RPC 리플렉션 결과 캐싱.
- 데이터 디렉터리 마이그레이션 마법사: 사전 점검 + VACUUM INTO 스냅샷 복사 + 행 수 패리티 검증 + 실패 시 전체 롤백 (`pkg/datamigrate`).

**wsh CLI 및 통합**

- UTF-8 텍스트 페이로드 플래그(`--send-file` / `--text-file` / `--prompt-file` / `--message-file`, `-`=stdin)가 agent / run / scheduledtask / ai 진입점에 적용되어, 비 ASCII 텍스트가 Windows argv 깨짐을 피합니다.
- Session watch는 include / `!` 제외 셀렉터로 프로세스 수준 세션 이벤트를 구독합니다.
- `wsh block refresh`는 web 블록을 그 자리에서 다시 로드합니다(blockId와 URL 모두 불변).
- 외부 Agent 편의 기능: `wsh agent list --json`, 최대 30분의 `wsh session wait`와 문서화된 종료 코드.
- `wsh hub sources|list|act|propose-mount`는 기본 dry-run이고, 무헤드 Hero Bot 및 ScheduledTask 실행에 임시 `observe+data` `SNORKELING_AGENT_TOKEN_FILE`을 자동 주입합니다 (`cmd/wsh/cmd/wshcmd-hub.go`, `pkg/wshrpc/wshserver/headless_auth.go`).
- 새로운 무헤드 진입점: `wsh agent run`(백그라운드 실행: start/list/get/logs/send/abort/close), `wsh agentstatus`, `wsh hero`, `wsh data create`, `wsh session annotate` (`cmd/wsh/cmd/wshcmd-agent-run.go`, `cmd/wsh/cmd/wshcmd-agentstatus.go`, `cmd/wsh/cmd/wshcmd-hero.go`, `cmd/wsh/cmd/wshcmd-data.go`, `cmd/wsh/cmd/wshcmd-session.go`).

Wave는 macOS, Linux, Windows에서 동작하는 오픈소스 AI 통합 터미널입니다. 어떤 AI 모델과도 함께 사용할 수 있습니다. OpenAI, Claude, Gemini는 API 키를 직접 연결해 사용할 수 있고, Ollama 및 LM Studio를 통해 로컬 모델도 실행할 수 있습니다. 계정 생성은 필요하지 않습니다.

또한 Wave는 네트워크 중단이나 재시작 이후에도 유지되는 내구성 있는 SSH 세션을 지원하며, 자동 재연결 기능을 제공합니다. 내장 그래픽 에디터로 원격 파일을 편집하고, 터미널을 벗어나지 않고도 파일을 인라인으로 미리볼 수 있습니다.

### UI 미리보기

Snorkeling 커스텀 스크린샷:

![Snorkeling Custom Screenshot](./assets/snorkeling-custom-screenshot.png)

원본 Wave 스크린샷:

![WaveTerm Screenshot](./assets/wave-screenshot.webp)

## 주요 기능

- Wave AI - 터미널 출력과 위젯을 이해하고 파일 작업까지 수행할 수 있는 컨텍스트 인지형 터미널 어시스턴트
- 내구성 있는 SSH 세션 - 연결 끊김, 네트워크 변경, Wave 재시작 상황에서도 자동 재연결로 세션 유지
- 터미널 블록, 에디터, 웹 브라우저, AI 어시스턴트를 유연하게 배치할 수 있는 드래그 앤 드롭 인터페이스
- 구문 강조와 최신 편집 기능을 제공하는 원격 파일 편집용 내장 에디터
- 원격 파일용 풍부한 미리보기 시스템 (Markdown, 이미지, 동영상, PDF, CSV, 디렉터리)
- 블록 단위 빠른 전체 화면 토글 - 터미널/에디터/미리보기를 크게 보고 즉시 멀티 블록 보기로 복귀
- 다중 모델을 지원하는 AI 채팅 위젯 (OpenAI, Claude, Azure, Perplexity, Ollama)
- 개별 명령을 분리하고 모니터링할 수 있는 Command Blocks
- 한 번의 클릭으로 원격 연결 및 전체 터미널/파일 시스템 접근
- 네이티브 시스템 백엔드를 사용하는 안전한 시크릿 저장 - API 키와 자격 증명을 로컬에 저장하고 SSH 세션 간 공유
- 탭 테마, 터미널 스타일, 배경 이미지 등 폭넓은 커스터마이징
- CLI에서 워크스페이스를 제어하고 세션 간 데이터를 공유하는 강력한 `wsh` 명령 시스템
- `wsh file`을 통한 연결형 파일 관리 - 로컬과 원격 SSH 호스트 간 파일 복사/동기화
- 로컬 AI 세션 브라우저 - Codex 및 Claude Code 대화 기록 탐색

## Wave AI

Wave AI는 워크스페이스 맥락을 이해하는 터미널 어시스턴트입니다.

- **터미널 컨텍스트**: 디버깅과 분석을 위해 터미널 출력과 스크롤백을 읽습니다.
- **파일 작업**: 자동 백업 및 사용자 승인 기반으로 파일 읽기/쓰기/편집을 수행합니다.
- **CLI 통합**: `wsh ai`로 명령줄에서 출력 파이프 연결 또는 파일 첨부가 가능합니다.
- **BYOK 지원**: OpenAI, Claude, Gemini, Azure 등 다양한 제공자에 API 키를 직접 연결할 수 있습니다.
- **로컬 모델**: Ollama, LM Studio 및 기타 OpenAI 호환 제공자를 통해 로컬 모델을 실행할 수 있습니다.
- **무료 베타**: 경험 개선 기간 동안 AI 크레딧이 제공됩니다.
- **곧 제공 예정**: 명령 실행 기능 (사용자 승인 기반)

자세한 내용은 [Wave AI 문서](https://nita121388.github.io/snorkeling/waveai)와 [Wave AI Modes 문서](https://nita121388.github.io/snorkeling/waveai-modes)를 참고하세요.

Snorkeling 전용 기능은 [Snorkeling 문서 사이트](https://nita121388.github.io/snorkeling/)의 [Snorkeling 기능](https://nita121388.github.io/snorkeling/snorkeling-features), [Agent 워크플로](https://nita121388.github.io/snorkeling/agent-workflow), [AI 세션](https://nita121388.github.io/snorkeling/ai-sessions), [버전 관리](https://nita121388.github.io/snorkeling/version-control) 페이지를 참고하세요.

## 설치

Wave Terminal은 macOS, Linux, Windows에서 동작합니다.

플랫폼별 설치 방법은 [여기](https://docs.waveterm.dev/gettingstarted)에서 확인할 수 있습니다.

직접 다운로드하여 설치하려면 [www.waveterm.dev/download](https://www.waveterm.dev/download)을 이용하세요.

### 최소 요구 사항

Wave Terminal은 다음 플랫폼에서 실행됩니다.

- macOS 11 이상 (arm64, x64)
- Windows 10 1809 이상 (x64)
- glibc-2.28 이상 기반 Linux (Debian 10, RHEL 8, Ubuntu 20.04 등) (arm64, x64)

WSH 헬퍼는 다음 플랫폼에서 실행됩니다.

- macOS 11 이상 (arm64, x64)
- Windows 10 이상 (x64)
- Linux Kernel 2.6.32 이상 (x64), Linux Kernel 3.1 이상 (arm64)

## 로드맵

Wave는 계속 발전하고 있습니다. 로드맵은 릴리스 목표에 맞춰 지속적으로 업데이트됩니다. [여기](./ROADMAP.md)에서 확인하세요.

향후 릴리스 방향에 의견을 주고 싶다면 [Discord](https://discord.gg/XfvZ334gwU)에 참여하거나 [Feature Request](https://github.com/wavetermdev/waveterm/issues/new/choose)를 등록해 주세요.

## Snorkeling 프로젝트 문서

- 프로젝트 헌장 (중국어): [docs/project/snorkeling-project-charter.md](./docs/project/snorkeling-project-charter.md)
- Agent 설정 (중국어): [docs/project/agent-config.md](./docs/project/agent-config.md)
- AI Sessions (중국어): [docs/project/ai-sessions.md](./docs/project/ai-sessions.md)
- CI/CD 및 릴리스 (중국어): [docs/project/ci-cd-release.md](./docs/project/ci-cd-release.md)
- 상류 동기화 가이드 (중국어): [docs/project/upstream-sync-playbook.md](./docs/project/upstream-sync-playbook.md)

## 링크

- 홈페이지 &mdash; https://www.waveterm.dev
- 다운로드 페이지 &mdash; https://www.waveterm.dev/download
- 문서 &mdash; https://docs.waveterm.dev
- X &mdash; https://x.com/wavetermdev
- Discord 커뮤니티 &mdash; https://discord.gg/XfvZ334gwU

## 소스에서 빌드

[Building Snorkeling](BUILD.md)을 참고하세요.

### 개발 빠른 시작

Git과 Node.js 22.12 이상을 설치한 뒤 저장소 루트에서 실행하세요:

```sh
npm run setup
npm run dev
```

`npm run setup`은 고정된 Task, Go, Zig 툴체인을 저장소 `.tools/` 디렉터리에 설치하며 시스템 PATH를 변경하지 않습니다. `npm run dev`는 해당 툴체인을 사용하고 개발 데이터를 `.runcfg/` 아래에 유지합니다.

명시적 profile과 Vite 포트로 두 번째 인스턴스를 실행하려면:

```sh
npm run dev -- --profile review --vite-port 51742
```

Electron CDP 검사가 필요하면 미리 정의된 디버그 진입점을 사용하세요:

```sh
npm run dev:cdp
```

이 진입점은 `cdp` profile을 사용하며 Vite 포트 `51742`와 CDP 포트 `9222`부터 탐색을 시작합니다. 런처는 점유된 포트를 자동으로 건너뛰고 실제 Vite/CDP URL을 출력합니다. 출력된 값을 `curl.exe .../json/version`과 `inspect-electron-ui.mjs`에 사용하세요. profile 데이터는 `.runcfg/<profile>/`에 있습니다. 포트 충돌 시 자동 전환 대신 실패하게 하려면 `--strict-port`를 추가하세요.

## 기여하기

Wave는 GitHub Issues를 이슈 추적에 사용합니다.

[기여 가이드](CONTRIBUTING.md)에서 더 많은 정보를 확인할 수 있습니다.

- [기여 방법](CONTRIBUTING.md#contributing-to-wave-terminal)
- [기여 가이드라인](CONTRIBUTING.md#high-level-expectations)

## 라이선스

Wave Terminal은 Apache-2.0 라이선스를 따릅니다. 의존성 정보는 [여기](./ACKNOWLEDGEMENTS.md)에서 확인할 수 있습니다.
