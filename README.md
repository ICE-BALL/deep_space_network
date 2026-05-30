# Deep Space Network Web Simulator

VS Code Live Server에서 바로 실행할 수 있는 HTML, CSS, JavaScript 기반 심우주 통신 시뮬레이터입니다.

## Files

```text
deep_space_network/
|-- index.html
|-- styles.css
|-- app.js
|-- main.py
|-- physics/
|-- network/
`-- visualization/
```

`index.html`, `styles.css`, `app.js`가 새 웹 버전입니다. 기존 Python 파일은 비교용으로 남겨두었습니다.

## Run With Go Live

1. VS Code에서 `deep_space_network` 폴더를 엽니다.
2. `index.html` 파일을 엽니다.
3. 오른쪽 아래 `Go Live` 버튼을 누릅니다.
4. 브라우저에서 시뮬레이터를 조작합니다.

## What It Shows

- Earth-Mars circular orbit model from day 0 to day 780
- One-way light-time latency graph
- Solar conjunction blackout near the middle of the cycle
- TCP timeout failure when RTT exceeds 10 minutes
- DTN routing through an L4 relay during direct-link blackout
