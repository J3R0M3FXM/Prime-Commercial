package ph.primenetwork.prime;

import android.content.res.Configuration;
import android.graphics.Color;
import android.view.View;
import android.view.Window;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Reports the real Android setting independently of the WebView's light theme. */
@CapacitorPlugin(name = "PrimeAppearance")
public class AppearancePlugin extends Plugin {
    private boolean isDark() {
        return (getContext().getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }
    private JSObject theme() {
        JSObject result = new JSObject();
        result.put("dark", isDark());
        return result;
    }
    @PluginMethod
    public void getSystemTheme(PluginCall call) { call.resolve(theme()); }
    @Override
    protected void handleOnConfigurationChanged(Configuration config) { notifyListeners("systemThemeChanged", theme()); }
    @Override
    protected void handleOnResume() { notifyListeners("systemThemeChanged", theme()); }
    @PluginMethod
    public void setChrome(PluginCall call) {
        String background = call.getString("background", "#17222e");
        if (!background.matches("#[0-9a-fA-F]{6}")) { call.reject("Invalid theme color"); return; }
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            window.setStatusBarColor(Color.parseColor(background));
            window.setNavigationBarColor(Color.parseColor(background));
            View decor = window.getDecorView();
            int flags = decor.getSystemUiVisibility();
            int lightIcons = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            decor.setSystemUiVisibility(dark ? flags & ~lightIcons : flags | lightIcons);
            call.resolve();
        });
    }
}
