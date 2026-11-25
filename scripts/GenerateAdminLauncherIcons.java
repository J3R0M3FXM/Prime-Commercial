import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import javax.imageio.ImageIO;

class GenerateAdminLauncherIcons {
    public static void main(String[] args) throws Exception {
        Path sourcePath = Path.of(args[0]);
        BufferedImage source = ImageIO.read(sourcePath.toFile());
        String[] densities = {"mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"};
        int[] sizes = {48, 72, 96, 144, 192};
        for (int index = 0; index < sizes.length; index++) {
            Path directory = Path.of("android/app/src/main/res/mipmap-" + densities[index]);
            Files.createDirectories(directory);
            write(source, sizes[index], sizes[index], directory.resolve("ic_launcher.png"));
            Files.copy(directory.resolve("ic_launcher.png"), directory.resolve("ic_launcher_round.png"), StandardCopyOption.REPLACE_EXISTING);
            int adaptiveSize = sizes[index] * 108 / 48;
            write(source, adaptiveSize, Math.round(adaptiveSize * 0.66f), directory.resolve("ic_launcher_foreground.png"));
        }
        System.out.println("Generated all launcher densities from the approved artwork.");
    }

    private static void write(BufferedImage source, int size, int artworkSize, Path destination) throws Exception {
        BufferedImage image = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
        Graphics2D graphics = image.createGraphics();
        graphics.setColor(new Color(0x123652));
        graphics.fillRect(0, 0, size, size);
        graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        int inset = (size - artworkSize) / 2;
        graphics.drawImage(source, inset, inset, artworkSize, artworkSize, null);
        graphics.dispose();
        ImageIO.write(image, "png", destination.toFile());
    }
}
