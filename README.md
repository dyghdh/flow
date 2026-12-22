# Flow — Interactive Ripple Shader

클릭·터치·드래그로 다중 물결을 만들 수 있는 WebGL 셰이더 데모입니다.

## 주요 개선 사항

- `index.html`, `styles.css`, `script.js`로 분리돼 있던 코드를 하나로 통합
- 외부 CDN(Three.js) 의존성 제거 — 순수 WebGL GLSL 셰이더 + 미지원 환경용 Canvas 2D 자동 폴백
- 화면비(`aspect ratio`) 및 `devicePixelRatio` 보정으로 와이드·HiDPI 화면에서도 정확한 원형 물결 렌더링
- 최대 12개 동시 물결, 감쇠 애니메이션, 드래그 궤적(Trail), 자동 물결(Auto) 지원
- 4가지 컬러 팔레트(`Ocean`, `Aurora`, `Sunset`, `Mono`)와 접이식 컨트롤 패널

## 단축키

- `Space`: 일시정지 / 재개
- `C`: 물결 초기화
- `1`–`4`: 팔레트 전환
