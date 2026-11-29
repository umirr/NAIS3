package net.nais3.mobile;

import java.io.*;
import java.util.Enumeration;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/** PC exports stream STORED images with trailing data descriptors. ZipInputStream
 * cannot read these entries; ZipFile resolves their sizes from the central directory.
 */
final class PcBackupArchive implements Closeable {
    private final File staged;
    private final ZipFile zip;
    PcBackupArchive(InputStream input, File cacheDirectory) throws IOException {
        staged = File.createTempFile("nais-backup-", ".zip", cacheDirectory);
        try {
            try (InputStream source = input; OutputStream output = new FileOutputStream(staged)) {
                byte[] buffer = new byte[32768];
                long total = 0; int n;
                while ((n = source.read(buffer)) != -1) {
                    total += n;
                    if (total > 8L * 1024 * 1024 * 1024) throw new IOException("Backup exceeds supported archive size");
                    output.write(buffer, 0, n);
                }
            }
            zip = new ZipFile(staged);
        } catch (IOException | RuntimeException error) { staged.delete(); throw error; }
    }
    Enumeration<? extends ZipEntry> entries() { return zip.entries(); }
    InputStream open(ZipEntry entry) throws IOException { return zip.getInputStream(entry); }
    @Override public void close() throws IOException {
        try { zip.close(); } finally { staged.delete(); }
    }
}
