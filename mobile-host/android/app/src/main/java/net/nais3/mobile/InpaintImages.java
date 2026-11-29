package net.nais3.mobile;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;

final class InpaintImages {
    private static Bitmap decode(String base64) {
        if (base64 == null || base64.length() > 180 * 1024 * 1024) throw new IllegalArgumentException("Invalid inpaint image");
        byte[] data = Base64.decode(base64.replaceFirst("^data:[^,]+,", ""), Base64.DEFAULT);
        BitmapFactory.Options bounds = new BitmapFactory.Options(); bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, bounds);
        if (bounds.outWidth < 1 || bounds.outHeight < 1 || (long) bounds.outWidth * bounds.outHeight > 32L * 1024 * 1024) throw new IllegalArgumentException("Inpaint image dimensions exceed supported size");
        BitmapFactory.Options options = new BitmapFactory.Options(); options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap image = BitmapFactory.decodeByteArray(data, 0, data.length, options);
        if (image == null) throw new IllegalArgumentException("Cannot decode inpaint image");
        return image;
    }
    private static String encode(Bitmap image) {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        if (!image.compress(Bitmap.CompressFormat.PNG, 100, output)) throw new IllegalStateException("Cannot encode inpaint image");
        return Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP);
    }
    static JSObject prepare(String source, String mask, int width, int height) {
        if (width < 64 || height < 64 || width % 64 != 0 || height % 64 != 0 || (long) width * height > 3L * 1024 * 1024) throw new IllegalArgumentException("Invalid inpaint resolution");
        Bitmap original = null, resized = null, rawMask = null, small = null, normalized = null;
        try {
            original = decode(source);
            rawMask = decode(mask);
            if (original.getWidth() != rawMask.getWidth() || original.getHeight() != rawMask.getHeight()) throw new IllegalArgumentException("Mask dimensions must match the original image");
            resized = Bitmap.createScaledBitmap(original, width, height, true);
            int mw = width / 8, mh = height / 8;
            small = Bitmap.createScaledBitmap(rawMask, mw, mh, true);
            int[] pixels = new int[mw * mh]; small.getPixels(pixels, 0, mw, 0, 0, mw, mh);
            int[] output = InpaintMask.expand(pixels, width, height);
            normalized = Bitmap.createBitmap(output, width, height, Bitmap.Config.ARGB_8888);
            normalized.setHasAlpha(false);
            return new JSObject().put("imageBase64", encode(resized)).put("maskBase64", encode(normalized));
        } finally {
            if (normalized != null) normalized.recycle();
            if (small != null && small != rawMask) small.recycle();
            if (rawMask != null) rawMask.recycle();
            if (resized != null && resized != original) resized.recycle();
            if (original != null) original.recycle();
        }
    }
}
