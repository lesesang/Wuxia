// 토스 앱 안에서 돌 때 쓰는 다리. 토스용 묶음에만 js/toss-bridge.js가 들어가 globalThis.TossBridge를 채운다.
// 일반 브라우저와 테스트에서는 null이다.
export const toss = globalThis.TossBridge || null;
