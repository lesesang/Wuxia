// 안드로이드 앱 안에서 돌 때 쓰는 다리. 앱 묶음에만 들어가는 play/bridge.js가 globalThis.AppShell을 채운다.
// 일반 브라우저와 테스트에서는 null이다. kind는 "android"다.
//   storage.get/set/remove(key[, value])  기기 저장소 (Promise)
//   onBack(handler)                       시스템 뒤로 가기
//   onActive(handler)                     앱이 앞으로 오거나(true) 뒤로 갈 때(false), 없어도 된다
//   close()                               앱 닫기
//   version()                             앱의 판 번호, 없어도 된다
//   saveFile(fileName, text)              기록 파일 남기기, 사용자가 그만두면 false
//   cloud.status()/signIn()               구글 계정(플레이 게임즈) 연결 상태 { configured, signedIn, name }
//   cloud.load()/save(text, desc)/remove() 계정에 남긴 기록 하나를 읽고, 쓰고, 지운다
export const shell = globalThis.AppShell || null;
