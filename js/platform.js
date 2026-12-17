// 앱 껍데기(토스 미니앱, 안드로이드 앱) 안에서 돌 때 쓰는 다리. 그 묶음에만 들어가는 스크립트가 globalThis.AppShell을 채운다.
// 일반 브라우저와 테스트에서는 null이다. kind는 "toss" 또는 "android"다.
//   storage.get/set/remove(key[, value])  기기 저장소 (Promise)
//   onBack(handler)                       시스템 뒤로 가기
//   onActive(handler)                     앱이 앞으로 오거나(true) 뒤로 갈 때(false), 없어도 된다
//   close()                               앱 닫기
//   version()                             앱의 판 번호, 없어도 된다
//   saveFile(fileName, text)              기록 파일 남기기, 사용자가 그만두면 false
export const shell = globalThis.AppShell || null;
