package net.nais3.mobile;
import java.util.concurrent.atomic.AtomicReference;
final class DocumentPickerGate {
    private static final AtomicReference<String> owner = new AtomicReference<>();
    static boolean acquire(String key) { return owner.compareAndSet(null, key); }
    static void release(String key) { owner.compareAndSet(key, null); }
}
