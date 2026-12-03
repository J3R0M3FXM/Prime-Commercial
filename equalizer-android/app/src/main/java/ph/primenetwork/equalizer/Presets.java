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
        int[][] profiles = {{0,0,0,0,0},{6,4,2,0,-1},{8,5,2,-1,-2},{-2,-1,0,3,6},{-2,-1,2,4,3},{5,3,-1,2,4},{2,4,1,-1,2},{6,2,-2,2,5},{-2,-3,0,3,5},{3,1,0,2,3}};
        int[] profile = profiles[index % profiles.length]; int variation = (index / profiles.length) - 4;
        for (int i = 0; i < 5; i++) EqualizerPrefs.setBand(context, i, Math.max(-12, Math.min(12, profile[i] + variation)));
        EqualizerPrefs.setPreamp(context, index % 5 == 0 ? -2 : -4);
    }
}
