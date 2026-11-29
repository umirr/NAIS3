package net.nais3.mobile;
import java.util.Arrays;
public final class InpaintMaskRegression {
    public static void main(String[] args) {
        int[] small = new int[64]; Arrays.fill(small, 0xff000000); small[0] = 0xffffffff;
        int[] mask = InpaintMask.expand(small, 64, 64);
        int count = 0;
        for (int y = 0; y < 64; y++) for (int x = 0; x < 64; x++) {
            if (mask[y * 64 + x] == 0xffffffff) count++;
            if (mask[y * 64 + x] != (x < 8 && y < 8 ? 0xffffffff : 0xff000000)) throw new AssertionError("Mask block alignment failed");
        }
        if (count != 64) throw new AssertionError("Painted block changed");
        Arrays.fill(small, 0x00ffffff);
        boolean rejected = false;
        try { InpaintMask.expand(small, 64, 64); } catch (IllegalArgumentException expected) { rejected = true; }
        if (!rejected) throw new AssertionError("Transparent mask accepted");
        rejected = false;
        try { InpaintMask.expand(small, 65, 64); } catch (IllegalArgumentException expected) { rejected = true; }
        if (!rejected) throw new AssertionError("Invalid dimensions accepted");
        System.out.println("Inpaint block alignment, alpha and empty-mask checks passed");
    }
}
