package io.github.lesesang.wuxia;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.games.AuthenticationResult;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.games.PlayGames;
import com.google.android.gms.games.PlayGamesSdk;
import com.google.android.gms.games.SnapshotsClient;
import com.google.android.gms.games.snapshot.Snapshot;
import com.google.android.gms.games.snapshot.SnapshotMetadata;
import com.google.android.gms.games.snapshot.SnapshotMetadataChange;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 구글 플레이 게임즈로 로그인하고, 게임 기록을 그 계정의 저장된 게임(스냅숏) 하나에 남기고 불러온다.
 * 게임 화면에서는 play/bridge.js의 AppShell.cloud로 부른다.
 * 플레이 게임즈의 프로젝트 번호(res/values/games.xml)가 비어 있으면 아무것도 하지 않고 configured=false로 답한다.
 * 실패하면 구글이 준 오류 번호를 로그인에서는 error로, 기록을 다룰 때는 거절의 code로 준다.
 * 남길 때 expect를 받으면, 계정의 기록이 그 이름(save_id)의 기록일 때만 덮어쓰고 아니면 conflict와 계정의 기록을 준다.
 * 플레이 게임즈는 켜는 순간 저절로 로그인을 시도하므로, 구글 계정을 고른 사람에게만 앱을 열 때 켠다(start).
 * 처음 연 사람과 로그인 없이 하는 사람은 로그인 단추를 누를 때 켠다.
 */
@CapacitorPlugin(name = "PlayGames")
public class PlayGamesPlugin extends Plugin {

    private static final String SAVE_NAME = "records";
    private static final int POLICY = SnapshotsClient.RESOLUTION_POLICY_MOST_RECENTLY_MODIFIED;

    private static volatile boolean started = false;

    static boolean configured(android.content.Context context) {
        return !context.getString(R.string.game_services_project_id).trim().isEmpty();
    }

    /** 게임이 남긴 계정 선택(기기 저장소의 wuxia-cloud). 구글 계정으로 하기로 했으면 true */
    static boolean chosen(android.content.Context context) {
        String raw = context.getSharedPreferences("CapacitorStorage", android.content.Context.MODE_PRIVATE).getString("wuxia-cloud", null);
        if (raw == null) return false;
        try {
            JSONObject data = new JSONObject(raw);
            String mode = data.optString("mode", "");
            // 계정 선택이 생기기 전에 계정에 남긴 적이 있으면 구글 계정을 고른 것으로 본다
            return mode.equals("google") || (mode.isEmpty() && data.optLong("at", 0) > 0);
        } catch (JSONException error) {
            return false;
        }
    }

    /** 플레이 게임즈를 켠다. 한 번만 켜진다 */
    static synchronized void start(android.content.Context context) {
        if (started || !configured(context)) return;
        PlayGamesSdk.initialize(context.getApplicationContext());
        started = true;
    }

    private SnapshotsClient snapshots() {
        return PlayGames.getSnapshotsClient(getActivity());
    }

    @PluginMethod
    public void status(PluginCall call) {
        if (!configured(getContext())) {
            notConfigured(call);
            return;
        }
        if (!started) {
            answer(call, false);
            return;
        }
        PlayGames.getGamesSignInClient(getActivity()).isAuthenticated().addOnCompleteListener(task -> settle(call, task));
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        if (!configured(getContext())) {
            notConfigured(call);
            return;
        }
        // 플레이 게임즈를 켜고 로그인 창을 띄우는 일은 화면 스레드에서 한다
        getActivity().runOnUiThread(() -> {
            start(getContext());
            PlayGames.getGamesSignInClient(getActivity()).signIn().addOnCompleteListener(task -> settle(call, task));
        });
    }

    /** 로그인 결과를 알린다. 실패하면 구글이 준 오류 번호(error)를 함께 준다. 로그인되었으면 계정 이름(name)과 계정을 가리는 번호(id)를 준다 */
    private void settle(PluginCall call, Task<AuthenticationResult> task) {
        if (task.isSuccessful()) {
            answer(call, task.getResult().isAuthenticated());
            return;
        }
        Exception error = task.getException();
        JSObject result = new JSObject();
        result.put("configured", true);
        result.put("signedIn", false);
        if (error instanceof ApiException) result.put("error", ((ApiException) error).getStatusCode());
        call.resolve(result);
    }

    private static String codeOf(Exception error) {
        return error instanceof ApiException ? String.valueOf(((ApiException) error).getStatusCode()) : null;
    }

    private boolean ready(PluginCall call) {
        if (configured(getContext()) && started) return true;
        call.reject("플레이 게임즈가 설정되지 않았습니다");
        return false;
    }

    private void notConfigured(PluginCall call) {
        JSObject result = new JSObject();
        result.put("configured", false);
        result.put("signedIn", false);
        call.resolve(result);
    }

    private void answer(PluginCall call, boolean signedIn) {
        JSObject result = new JSObject();
        result.put("configured", true);
        result.put("signedIn", signedIn);
        if (!signedIn) {
            call.resolve(result);
            return;
        }
        PlayGames.getPlayersClient(getActivity()).getCurrentPlayer().addOnCompleteListener(task -> {
            if (task.isSuccessful() && task.getResult() != null) {
                result.put("name", task.getResult().getDisplayName());
                result.put("id", task.getResult().getPlayerId());
            }
            call.resolve(result);
        });
    }

    /** 계정에 남긴 기록. 없으면 data가 비어 있다 */
    @PluginMethod
    public void load(PluginCall call) {
        if (!ready(call)) return;
        snapshots().open(SAVE_NAME, true, POLICY).addOnCompleteListener(task -> {
            Snapshot snapshot = task.isSuccessful() ? task.getResult().getData() : null;
            if (snapshot == null) {
                call.reject("계정의 기록을 열지 못했습니다", codeOf(task.getException()), task.getException());
                return;
            }
            try {
                String text = textOf(snapshot);
                snapshots().discardAndClose(snapshot);
                JSObject result = new JSObject();
                if (text != null) result.put("data", text);
                call.resolve(result);
            } catch (IOException error) {
                snapshots().discardAndClose(snapshot);
                call.reject("계정의 기록을 읽지 못했습니다", error);
            }
        });
    }

    @PluginMethod
    public void save(PluginCall call) {
        String data = call.getString("data");
        if (data == null) {
            call.reject("남길 기록이 없습니다");
            return;
        }
        if (!ready(call)) return;
        String description = call.getString("description", "");
        // 이 기기가 마지막으로 보거나 남긴 계정의 기록 이름. 없으면 살피지 않고 덮어쓴다
        String expect = call.getString("expect");
        snapshots().open(SAVE_NAME, true, POLICY).addOnCompleteListener(task -> {
            Snapshot snapshot = task.isSuccessful() ? task.getResult().getData() : null;
            if (snapshot == null) {
                call.reject("계정의 기록을 열지 못했습니다", codeOf(task.getException()), task.getException());
                return;
            }
            try {
                if (expect != null) {
                    // 그사이 다른 기기가 남긴 기록이면 덮어쓰지 않고 돌려준다
                    String current = textOf(snapshot);
                    String id = current == null ? null : saveIdOf(current);
                    if (id != null && !id.equals(expect)) {
                        snapshots().discardAndClose(snapshot);
                        JSObject result = new JSObject();
                        result.put("conflict", true);
                        result.put("data", current);
                        call.resolve(result);
                        return;
                    }
                }
                snapshot.getSnapshotContents().writeBytes(pack(data));
            } catch (IOException error) {
                snapshots().discardAndClose(snapshot);
                call.reject("기록을 담지 못했습니다", error);
                return;
            }
            SnapshotMetadataChange change = new SnapshotMetadataChange.Builder().setDescription(description).build();
            snapshots().commitAndClose(snapshot, change).addOnCompleteListener(done -> {
                if (done.isSuccessful()) call.resolve();
                else call.reject("계정에 기록을 남기지 못했습니다", codeOf(done.getException()), done.getException());
            });
        });
    }

    /** 계정에 남긴 기록을 지운다. 기기와 구글 서버 양쪽에서 지워진다 */
    @PluginMethod
    public void remove(PluginCall call) {
        if (!ready(call)) return;
        snapshots().open(SAVE_NAME, true, POLICY).addOnCompleteListener(task -> {
            Snapshot snapshot = task.isSuccessful() ? task.getResult().getData() : null;
            if (snapshot == null) {
                call.reject("계정의 기록을 열지 못했습니다", codeOf(task.getException()), task.getException());
                return;
            }
            SnapshotMetadata metadata = snapshot.getMetadata().freeze();
            snapshots().discardAndClose(snapshot).addOnCompleteListener(closed ->
                snapshots().delete(metadata).addOnCompleteListener(deleted -> {
                    if (deleted.isSuccessful()) call.resolve();
                    else call.reject("계정의 기록을 지우지 못했습니다", codeOf(deleted.getException()), deleted.getException());
                }));
        });
    }

    /** 저장된 게임에 담긴 글. 비어 있으면 null */
    private static String textOf(Snapshot snapshot) throws IOException {
        byte[] raw = snapshot.getSnapshotContents().readFully();
        return raw == null || raw.length == 0 ? null : unpack(raw);
    }

    /** 게임 기록이면 그 이름(save_id, 예전 기록은 빈 글). 게임 기록이 아니면 null이라 덮어써도 된다 */
    private static String saveIdOf(String text) {
        try {
            JSONObject data = new JSONObject(text);
            if (!"wuxia-records".equals(data.optString("format"))) return null;
            return data.optString("save_id", "");
        } catch (JSONException error) {
            return null;
        }
    }

    // 저장된 게임 하나의 크기에는 끝이 있어서 줄여 담는다
    private static byte[] pack(String text) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (GZIPOutputStream zip = new GZIPOutputStream(out)) {
            zip.write(text.getBytes(StandardCharsets.UTF_8));
        }
        return out.toByteArray();
    }

    private static String unpack(byte[] raw) throws IOException {
        if (raw.length < 2 || (raw[0] & 0xff) != 0x1f || (raw[1] & 0xff) != 0x8b) return new String(raw, StandardCharsets.UTF_8);
        try (InputStream in = new GZIPInputStream(new ByteArrayInputStream(raw)); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int n;
            while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
            return out.toString("UTF-8");
        }
    }
}
