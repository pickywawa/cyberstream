package app.cybertv.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;

/**
 * Launch sound played with the animated splash (res/raw/splash_sound.ogg, rendered by
 * scripts/brand-sound.cjs). Played natively so it starts on time, even before the web app has loaded.
 * The user can turn it off in Settings → Appearance (stored here, since the web settings live in localStorage).
 */
final class SplashSound {
    private static final String PREFS = "cyber_prefs";
    private static final String KEY = "splashSound";

    private SplashSound() {}

    static boolean enabled(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY, true);
    }

    static void setEnabled(Context c, boolean on) {
        SharedPreferences.Editor e = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        e.putBoolean(KEY, on).apply();
    }

    static void play(Context c) {
        AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        // phones in silent / vibrate mode stay quiet
        if (am != null && am.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return;
        MediaPlayer mp = new MediaPlayer();
        try (AssetFileDescriptor fd = c.getResources().openRawResourceFd(R.raw.splash_sound)) {
            mp.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            mp.setDataSource(fd.getFileDescriptor(), fd.getStartOffset(), fd.getLength());
            mp.setOnCompletionListener(MediaPlayer::release);
            mp.setOnErrorListener((p, what, extra) -> { p.release(); return true; });
            mp.setOnPreparedListener(MediaPlayer::start);
            mp.prepareAsync();
        } catch (Exception e) {
            mp.release();
        }
    }
}
