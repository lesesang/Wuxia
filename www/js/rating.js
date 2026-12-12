// 게임물관리위원회에서 받은 이용 등급. 등급분류 결정을 받으면 채운다. 첫 화면 아래에 늘 보인다.
// 예: { age: "12", content: ["폭력성"], icon: "img/rating/12.png" }
//   age: "전체", "12", "15", "청소년이용불가" 가운데 하나
//   content: 위원회가 알려 준 내용정보(선정성, 폭력성, 공포, 언어의 부적절성, 약물, 범죄, 사행성)
//   icon: 위원회가 내려 준 등급 그림을 www/img/rating/에 두었으면 그 경로(없으면 비움)
export const GAME_RATING = null;

export function ratingText(rating = GAME_RATING) {
  if (!rating) return "";
  const age = rating.age === "전체" ? "전체 이용가" : rating.age === "청소년이용불가" ? "청소년 이용불가" : `${rating.age}세 이용가`;
  return rating.content?.length ? `${age}, ${rating.content.join(", ")}` : age;
}
