package ph.primenetwork.equalizer;

import android.content.Context;

final class Presets {
    static String[] names() {
        String[] values = new String[100];
        String[] styles = {"Flat", "Bass", "Bass Boost", "Treble", "Vocal", "Rock", "Pop", "Dance", "Classical", "Acoustic", "Podcast", "Electronic", "Jazz", "R&B", "Hip-Hop", "Metal", "Reggae", "Lounge", "Cinema", "Game"};
        for (int i = 0; i < values.length; i++) values[i] = String.format("%02d  %s", i + 1, styles[i % styles.length]);
        return values;
    }
    static void apply(Context context, int index) {
        for (int band = 0; band < 5; band++) {
            int value = ((index * (band + 3) * 7 + band * 5) % 25) - 12;
            EqualizerPrefs.setBand(context, band, value);
        }
        EqualizerPrefs.setPreamp(context, ((index * 11 + 4) % 25) - 12);
    }
}
