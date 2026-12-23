package io.github.lesesang.wuxia;

import android.app.Application;

public class WuxiaApplication extends Application {

    @Override
    public void onCreate() {
        super.onCreate();
        // 구글 계정으로 하기로 한 사람만 앱을 열 때 플레이 게임즈를 켜서 저절로 로그인되게 한다.
        // 처음 연 사람에게는 게임이 먼저 구글 계정으로 할지 묻는다(www/js/cloud.js)
        if (PlayGamesPlugin.chosen(this)) PlayGamesPlugin.start(this);
    }
}
