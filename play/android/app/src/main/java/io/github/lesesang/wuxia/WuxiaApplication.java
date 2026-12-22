package io.github.lesesang.wuxia;

import android.app.Application;
import com.google.android.gms.games.PlayGamesSdk;

public class WuxiaApplication extends Application {

    @Override
    public void onCreate() {
        super.onCreate();
        // 플레이 게임즈의 프로젝트 번호를 넣었을 때만 켠다(res/values/games.xml)
        if (PlayGamesPlugin.configured(this)) PlayGamesSdk.initialize(this);
    }
}
