package net.nais3.mobile;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;

public final class DocumentPickerGateRegression {
    public static void main(String[] args) throws Exception {
        if (!DocumentPickerGate.acquire("folder")) throw new AssertionError("First picker blocked");
        DocumentPickerGate.release("backup");
        if (DocumentPickerGate.acquire("backup")) throw new AssertionError("Wrong owner released picker");
        DocumentPickerGate.release("folder");
        CountDownLatch ready = new CountDownLatch(24), start = new CountDownLatch(1), attempted = new CountDownLatch(24);
        AtomicInteger winners = new AtomicInteger();
        Thread[] workers = new Thread[24];
        for (int i = 0; i < workers.length; i++) {
            final String owner = "picker-" + i;
            workers[i] = new Thread(() -> {
                try {
                    ready.countDown(); start.await();
                    boolean acquired = DocumentPickerGate.acquire(owner);
                    if (acquired) winners.incrementAndGet();
                    attempted.countDown(); attempted.await();
                    if (acquired) DocumentPickerGate.release(owner);
                } catch (InterruptedException error) { throw new RuntimeException(error); }
            });
            workers[i].start();
        }
        ready.await(); start.countDown();
        for (Thread worker : workers) worker.join();
        if (winners.get() != 1) throw new AssertionError("Overlapping pickers: " + winners.get());
        if (!DocumentPickerGate.acquire("retry")) throw new AssertionError("Lock not released");
        DocumentPickerGate.release("retry");
    }
}
