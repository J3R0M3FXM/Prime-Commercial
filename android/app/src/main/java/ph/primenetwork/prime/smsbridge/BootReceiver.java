package ph.primenetwork.prime.smsbridge;
import android.content.*;
public final class BootReceiver extends BroadcastReceiver {public void onReceive(Context context,Intent intent){if(!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()))return;try(BridgeStore store=new BridgeStore(context)){if(store.enabled()||store.prefs().getBoolean("adminAlertsEnabled",false)){ListenerService.start(context);if(store.enabled()&&!store.pending().isEmpty())SyncJob.schedule(context);}}}}
