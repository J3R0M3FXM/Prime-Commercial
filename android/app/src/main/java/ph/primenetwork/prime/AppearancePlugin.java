package ph.primenetwork.prime;

import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Reports Android appearance and paints the area behind transparent system bars. */
@CapacitorPlugin(name = "PrimeAppearance")
public class AppearancePlugin extends Plugin {
    private Integer chromeBackground;
    private boolean chromeDark;

    private boolean isDark() {
        return (getContext().getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }
    private JSObject theme() {
        JSObject result = new JSObject();
        result.put("dark", isDark());
        return result;
    }
    private void applyChrome() {
        if (chromeBackground == null) return;
        Window window = getActivity().getWindow();
        View decor = window.getDecorView();
        // Android 15/16 ignore legacy bar-color setters. Capacitor adds safe-area
        // padding to this decor view, so its background is what the system shows.
        decor.setBackgroundColor(chromeBackground);
        window.setBackgroundDrawable(new ColorDrawable(chromeBackground));
        getBridge().getWebView().setBackgroundColor(chromeBackground);
        if (Build.VERSION.SDK_INT < 35) {
            window.setStatusBarColor(chromeBackground);
            window.setNavigationBarColor(chromeBackground);
        }
        if (Build.VERSION.SDK_INT >= 29) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
        controller.setAppearanceLightStatusBars(!chromeDark);
        controller.setAppearanceLightNavigationBars(!chromeDark);
    }
    private void restoreChromeAfterLifecycle() {
        // Run after the core SystemBars plugin's configuration/resume work.
        getActivity().getWindow().getDecorView().post(this::applyChrome);
    }
    @PluginMethod
    public void getSystemTheme(PluginCall call) { call.resolve(theme()); }
    @Override
    protected void handleOnConfigurationChanged(Configuration config) {
        notifyListeners("systemThemeChanged", theme());
        restoreChromeAfterLifecycle();
    }
    @Override
    protected void handleOnResume() {
        notifyListeners("systemThemeChanged", theme());
        restoreChromeAfterLifecycle();
    }
    @PluginMethod
    public void setChrome(PluginCall call) {
        String background = call.getString("background", "#17222e");
        if (!background.matches("#[0-9a-fA-F]{6}")) { call.reject("Invalid theme color"); return; }
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        getActivity().runOnUiThread(() -> {
            chromeBackground = Color.parseColor(background);
            chromeDark = dark;
            applyChrome();
            call.resolve();
        });
    }
}
