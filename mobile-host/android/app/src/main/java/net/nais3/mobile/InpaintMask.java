package net.nais3.mobile;

final class InpaintMask {
    static int[] expand(int[] small, int width, int height) {
        if (width < 64 || height < 64 || width % 64 != 0 || height % 64 != 0 ||
            (long) width * height > 3L * 1024 * 1024 || small.length != (width / 8) * (height / 8)) throw new IllegalArgumentException("Invalid mask dimensions");
        int[] output = new int[width * height];
        boolean painted = false;
        for (int y = 0; y < height; y++) for (int x = 0; x < width; x++) {
            int pixel = small[(y / 8) * (width / 8) + x / 8];
            int alpha = pixel >>> 24;
            int luminance = (((pixel >> 16) & 255) * 299 + ((pixel >> 8) & 255) * 587 + (pixel & 255) * 114) / 1000;
            boolean white = luminance * alpha / 255 > 25;
            painted |= white;
            output[y * width + x] = white ? 0xffffffff : 0xff000000;
        }
        if (!painted) throw new IllegalArgumentException("Paint an area to inpaint before generating");
        return output;
    }
}
