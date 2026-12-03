package ph.primenetwork.equalizer;

import android.content.Context;
import android.content.SharedPreferences;

final class EqualizerPrefs {
    private static SharedPreferences prefs(Context context) { return context.getSharedPreferences("equalizer", Context.MODE_PRIVATE); }
    static boolean auto(Context context) { return prefs(context).getBoolean("auto", false); }
    static void setAuto(Context context, boolean value) { prefs(context).edit().putBoolean("auto", value).apply(); }
    static int band(Context context, int index) { return prefs(context).getInt("band_" + index, 0); }
    static void setBand(Context context, int index, int value) { prefs(context).edit().putInt("band_" + index, value).apply(); }
    static int preamp(Context context) { return prefs(context).getInt("preamp", 0); }
    static void setPreamp(Context context, int value) { prefs(context).edit().putInt("preamp", value).apply(); }
    static boolean limiter(Context context) { return prefs(context).getBoolean("limiter", true); }
    static void setLimiter(Context context, boolean value) { prefs(context).edit().putBoolean("limiter", value).apply(); }
}
