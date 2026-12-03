package ph.primenetwork.equalizer;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.CompoundButton;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.Switch;
import android.widget.Spinner;
import android.widget.ArrayAdapter;
import android.widget.TextView;

public final class MainActivity extends Activity {
    private static final int NOTIFICATION_REQUEST = 41;
    private final int[] frequencies = {60, 230, 910, 3600, 14000};
    private final String[] labels = {"60", "230", "910", "3.6k", "14k"};
    private int dp(float value) { return (int) (value * getResources().getDisplayMetrics().density + .5f); }
    private TextView text(String value, float size, int color) { TextView view = new TextView(this); view.setText(value.toUpperCase(java.util.Locale.ROOT)); view.setTypeface(Typeface.create("sans-serif-condensed", Typeface.BOLD)); view.setTextSize(size); view.setTextColor(color); return view; }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 23) { java.util.ArrayList<String> permissions = new java.util.ArrayList<>(); if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) permissions.add(Manifest.permission.POST_NOTIFICATIONS); if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) permissions.add(Manifest.permission.RECORD_AUDIO); if (!permissions.isEmpty()) requestPermissions(permissions.toArray(new String[0]), NOTIFICATION_REQUEST); }
        buildUi();
    }

    private void buildUi() {
        int bg = Color.rgb(6,21,43), secondary = Color.rgb(157,177,204), white = Color.WHITE;
        LinearLayout root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setPadding(dp(24), dp(28), dp(24), dp(20)); root.setBackgroundColor(bg);
        TextView title = text("Equalizer", 30, white); title.setText("Equalizer"); title.setTypeface(Typeface.create("sans-serif-condensed", Typeface.NORMAL)); title.setGravity(Gravity.CENTER); root.addView(title, new LinearLayout.LayoutParams(-1, dp(48)));
        TextView subtitle = text("Lightweight audio enhancement", 14, secondary); subtitle.setGravity(Gravity.CENTER); root.addView(subtitle, new LinearLayout.LayoutParams(-1, dp(30)));

        Switch auto = new Switch(this); auto.setText("ACTIVATE WHEN MUSIC PLAYS"); auto.setTypeface(Typeface.create("sans-serif-condensed", Typeface.BOLD)); auto.setTextSize(16); auto.setTextColor(white); auto.setChecked(EqualizerPrefs.auto(this)); auto.setPadding(0, dp(20), 0, dp(12));
        auto.setOnCheckedChangeListener((button, checked) -> { EqualizerPrefs.setAuto(this, checked); EqualizerService.sync(this); }); root.addView(auto, new LinearLayout.LayoutParams(-1, dp(70)));
        TextView hint = text("The equalizer watches active media playback and starts automatically. You can also leave it running from the notification.", 13, secondary); hint.setLineSpacing(0, 1.15f); root.addView(hint, new LinearLayout.LayoutParams(-1, dp(52)));

        Spinner presets = new Spinner(this); ArrayAdapter<String> presetAdapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, Presets.names()); presets.setAdapter(presetAdapter); presets.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() { public void onNothingSelected(android.widget.AdapterView<?> parent) {} public void onItemSelected(android.widget.AdapterView<?> parent, View view, int position, long id) { Presets.apply(MainActivity.this, position); } }); root.addView(presets, new LinearLayout.LayoutParams(-1, dp(48)));
        TextView preampLabel = text("Pre-amp gain", 14, white); preampLabel.setPadding(0, dp(8), 0, 0); root.addView(preampLabel, new LinearLayout.LayoutParams(-1, dp(30)));
        SeekBar preamp = new SeekBar(this); preamp.setMax(24); preamp.setProgress(EqualizerPrefs.preamp(this) + 12); preamp.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() { public void onProgressChanged(SeekBar b, int p, boolean f) { EqualizerPrefs.setPreamp(MainActivity.this, p - 12); EqualizerService.sync(MainActivity.this); } public void onStartTrackingTouch(SeekBar b) {} public void onStopTrackingTouch(SeekBar b) {} }); root.addView(preamp, new LinearLayout.LayoutParams(-1, dp(42)));
        Switch limiter = new Switch(this); limiter.setText("HARD LIMITER (PREVENTS CLIPPING)"); limiter.setTypeface(Typeface.create("sans-serif-condensed", Typeface.BOLD)); limiter.setTextColor(white); limiter.setChecked(EqualizerPrefs.limiter(this)); limiter.setOnCheckedChangeListener((button, checked) -> { EqualizerPrefs.setLimiter(this, checked); EqualizerService.sync(this); }); root.addView(limiter, new LinearLayout.LayoutParams(-1, dp(48)));

        LinearLayout bands = new LinearLayout(this); bands.setGravity(Gravity.CENTER); bands.setPadding(0, dp(18), 0, dp(10));
        for (int i = 0; i < frequencies.length; i++) {
            final int band = i; LinearLayout column = new LinearLayout(this); column.setOrientation(LinearLayout.VERTICAL); column.setGravity(Gravity.CENTER_HORIZONTAL);
            SeekBar bar = new SeekBar(this); bar.setMax(24); bar.setProgress(EqualizerPrefs.band(this, i) + 12); bar.setRotation(-90); bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() { public void onProgressChanged(SeekBar b, int p, boolean f) { EqualizerPrefs.setBand(MainActivity.this, band, p - 12); EqualizerService.sync(MainActivity.this); } public void onStartTrackingTouch(SeekBar b) {} public void onStopTrackingTouch(SeekBar b) {} });
            column.addView(bar, new LinearLayout.LayoutParams(dp(72), dp(230))); TextView label = text(labels[i], 12, secondary); label.setGravity(Gravity.CENTER); column.addView(label, new LinearLayout.LayoutParams(dp(72), dp(28))); bands.addView(column, new LinearLayout.LayoutParams(0, dp(270), 1));
        }
        root.addView(bands, new LinearLayout.LayoutParams(-1, dp(290)));
        TextView range = text("-12 dB                         0 dB                         +12 dB", 11, secondary); range.setGravity(Gravity.CENTER); root.addView(range, new LinearLayout.LayoutParams(-1, dp(28)));
        setContentView(root);
    }
}
