package ph.primenetwork.prime;

import android.content.Context;
import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.JSArray;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.OutputStream;
import java.util.UUID;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.RectF;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.graphics.pdf.PdfDocument;
import android.util.Base64;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.FileOutputStream;

@CapacitorPlugin(name = "ThermalPrint", permissions = {
    @Permission(alias = "bluetooth", strings = {Manifest.permission.BLUETOOTH_CONNECT})
})
public class ThermalPrintPlugin extends Plugin {
    private final java.util.concurrent.atomic.AtomicBoolean bluetoothBusy = new java.util.concurrent.atomic.AtomicBoolean(false);
    private BluetoothAdapter bluetooth() {
        BluetoothManager manager = (BluetoothManager)getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
        if (adapter == null) throw new IllegalStateException("Bluetooth is unavailable on this device.");
        if (!adapter.isEnabled()) throw new IllegalStateException("Turn on Bluetooth and pair the printer in Android Settings.");
        return adapter;
    }

    @PluginMethod
    public void listBluetoothPrinters(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetooth") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetooth", call, "bluetoothPermissionResult");
            return;
        }
        listPaired(call);
    }

    @PermissionCallback
    private void bluetoothPermissionResult(PluginCall call) {
        if (getPermissionState("bluetooth") == PermissionState.GRANTED) listPaired(call);
        else call.reject("Nearby devices permission is needed to connect to your paired printer.");
    }

    private void listPaired(PluginCall call) {
        try {
            JSArray printers = new JSArray();
            for (BluetoothDevice device : bluetooth().getBondedDevices()) {
                JSObject printer = new JSObject();
                printer.put("address", device.getAddress());
                printer.put("name", device.getName() == null ? "Paired Bluetooth device" : device.getName());
                printers.put(printer);
            }
            JSObject result = new JSObject(); result.put("printers", printers); call.resolve(result);
        } catch (Exception e) { call.reject(e.getMessage(), e); }
    }

    @PluginMethod
    public void printBluetooth(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetooth") != PermissionState.GRANTED) {
            call.reject("Load paired printers and allow Nearby devices access first."); return;
        }
        String address = call.getString("address", "");
        String image = call.getString("image", "");
        if (!BluetoothAdapter.checkBluetoothAddress(address) || !image.startsWith("data:image/png;base64,") || image.length() > 4000000) {
            call.reject("Select a paired ESC/POS printer and generate a valid slip."); return;
        }
        if (!bluetoothBusy.compareAndSet(false, true)) { call.reject("A Bluetooth print job is already running."); return; }
        new Thread(() -> {
            Bitmap bitmap = null;
            try {
                BluetoothDevice device = bluetooth().getRemoteDevice(address);
                if (device.getBondState() != BluetoothDevice.BOND_BONDED) throw new IllegalStateException("Pair this printer in Android Settings first.");
                byte[] bytes = Base64.decode(image.substring(image.indexOf(',') + 1), Base64.DEFAULT);
                bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (bitmap == null || bitmap.getWidth() != 409 || bitmap.getHeight() != 655) throw new IllegalArgumentException("Invalid delivery slip image.");
                try (BluetoothSocket socket = device.createRfcommSocketToServiceRecord(UUID.fromString("00001101-0000-1000-8000-00805F9B34FB"))) {
                    socket.connect();
                    OutputStream stream = socket.getOutputStream();
                    stream.write(new byte[]{0x1b, 0x40});
                    // GS v 0: native 1-bit raster, 49 bytes = 392 printer dots.
                    // Limit each ESC/POS band to 784 data bytes for small Bluetooth buffers.
                    for (int top = 0; top < bitmap.getHeight(); top += 16) {
                        int rows = Math.min(16, bitmap.getHeight() - top);
                        stream.write(new byte[]{0x1d, 0x76, 0x30, 0, 49, 0, (byte)rows, 0});
                        byte[] raster = new byte[49 * rows];
                        for (int y = 0; y < rows; y++) for (int x = 0; x < 392; x++) {
                            int pixel = bitmap.getPixel(x + 8, top + y);
                            int luminance = (((pixel >> 16) & 255) * 299 + ((pixel >> 8) & 255) * 587 + (pixel & 255) * 114) / 1000;
                            if (luminance < 160 && ((pixel >>> 24) & 255) > 127) raster[y * 49 + x / 8] |= (byte)(0x80 >> (x % 8));
                        }
                        stream.write(raster); stream.flush(); Thread.sleep(100);
                    }
                    // Closing immediately after flush can discard the last queued bands.
                    // Keep the link open without advancing past the 655-row label.
                    Thread.sleep(1200);
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("Bluetooth printing failed. Check the selected ESC/POS printer and connection. If paper started printing, check it before retrying.", e);
            } finally { if (bitmap != null) bitmap.recycle(); bluetoothBusy.set(false); }
        }, "prime-thermal-print").start();
    }

    @PluginMethod
    public void print(PluginCall call) {
        try {
            String image = call.getString("image", "");
            double height = call.getDouble("heightMm", 0.0);
            if (!image.startsWith("data:image/png;base64,") || image.length() > 4000000 || height != 80)
                throw new IllegalArgumentException("Invalid delivery slip.");
            byte[] bytes = Base64.decode(image.substring(image.indexOf(',') + 1), Base64.DEFAULT);
            Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (bitmap == null || bitmap.getWidth() != 409 || bitmap.getHeight() != 655) throw new IllegalArgumentException("Invalid slip image.");
            String title = call.getString("title", "Delivery Slip");
            getActivity().runOnUiThread(() -> {
                try {
                    PrintManager manager = (PrintManager)getActivity().getSystemService(Context.PRINT_SERVICE);
                    PrintAttributes attributes = new PrintAttributes.Builder()
                        .setMediaSize(new PrintAttributes.MediaSize("PRIME_50X80", "50 × 80 mm sticker", 1969, 3150))
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .setColorMode(PrintAttributes.COLOR_MODE_MONOCHROME)
                        .setResolution(new PrintAttributes.Resolution("THERMAL", "208 dpi", 208, 208)).build();
                    manager.print(title, new PrintDocumentAdapter() {
                        public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes, CancellationSignal cancel, LayoutResultCallback callback, Bundle extras) {
                            if (cancel.isCanceled()) { callback.onLayoutCancelled(); return; }
                            callback.onLayoutFinished(new PrintDocumentInfo.Builder("delivery-slip.pdf").setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).setPageCount(1).build(), true);
                        }
                        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination, CancellationSignal cancel, WriteResultCallback callback) {
                            if (cancel.isCanceled()) { callback.onWriteCancelled(); return; }
                            PdfDocument pdf = new PdfDocument();
                            try (FileOutputStream stream = new FileOutputStream(destination.getFileDescriptor())) {
                                int widthPt = (int)Math.round(50 / 25.4 * 72);
                                int heightPt = (int)Math.round(height / 25.4 * 72);
                                PdfDocument.Page page = pdf.startPage(new PdfDocument.PageInfo.Builder(widthPt, heightPt, 1).create());
                                page.getCanvas().drawBitmap(bitmap, null, new RectF(0, 0, widthPt, heightPt), null);
                                pdf.finishPage(page); pdf.writeTo(stream);
                                if (cancel.isCanceled()) callback.onWriteCancelled(); else callback.onWriteFinished(new PageRange[]{new PageRange(0,0)});
                            } catch (Exception e) { callback.onWriteFailed("Could not create delivery slip PDF."); }
                            finally { pdf.close(); }
                        }
                        public void onFinish() { bitmap.recycle(); }
                    }, attributes);
                    call.resolve();
                } catch (Exception e) { bitmap.recycle(); call.reject("Unable to open Android printing.", e); }
            });
        } catch (Exception e) { call.reject("Unable to prepare delivery slip.", e); }
    }
}
