package net.nais3.mobile;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.zip.*;

public final class PcBackupArchiveRegression {
    public static void main(String[] args) throws Exception {
        File fixture = new File(args[0]);
        boolean legacyFailed = false;
        try (ZipInputStream zip = new ZipInputStream(new FileInputStream(fixture))) {
            while (zip.getNextEntry() != null) zip.transferTo(OutputStream.nullOutputStream());
        } catch (ZipException expected) { legacyFailed = true; }
        if (!legacyFailed) throw new AssertionError("Fixture must reproduce the old reader failure");
        File cache = Files.createTempDirectory("nais-archive-regression-").toFile();
        try {
            try (PcBackupArchive archive = new PcBackupArchive(new FileInputStream(fixture), cache)) {
                var entries = archive.entries();
                int count = 0;
                while (entries.hasMoreElements()) {
                    ZipEntry entry = entries.nextElement();
                    if (entry.isDirectory()) continue;
                    try (InputStream input = archive.open(entry)) {
                        String value = new String(input.readAllBytes(), StandardCharsets.UTF_8);
                        if (!value.equals("PC streamed image")) throw new AssertionError("Asset bytes changed");
                    }
                    count++;
                }
                if (count != 1) throw new AssertionError("Asset missing");
            }
            if (cache.list().length != 0) throw new AssertionError("Temporary archive was not removed");
            boolean rejected = false;
            try { new PcBackupArchive(new ByteArrayInputStream(new byte[]{1,2,3}), cache); }
            catch (ZipException expected) { rejected = true; }
            if (!rejected || cache.list().length != 0) throw new AssertionError("Invalid archive cleanup failed");
        } finally { cache.delete(); }
        System.out.println("PC streamed STORED archive regression passed");
    }
}
