package ph.primenetwork.prime.smsbridge;
import ph.primenetwork.prime.MainActivity;
import ph.primenetwork.prime.R;
import ph.primenetwork.prime.SecureAdminAuthPlugin;
import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.*;
import org.json.*;
public final class ListenerService extends Service {
  private static final String CHANNEL="payment-listener";
  private static final String ALERT_CHANNEL="prime-admin-alerts";
  private static final long ALERT_POLL_MS=30000L;
  private final Handler handler=new Handler(Looper.getMainLooper());
  private PowerManager.WakeLock monitorWakeLock;
  private boolean wakeLockEnabled;
  private final Runnable wakeLockRenewer=new Runnable(){public void run(){if(!wakeLockEnabled)return;monitorWakeLock.acquire(600000L);handler.postDelayed(this,300000L);}};
  private final Runnable alertPoller=new Runnable(){public void run(){pollAdminAlerts();handler.postDelayed(this,ALERT_POLL_MS);}};
  public static void start(Context context){try{context.startForegroundService(new Intent(context,ListenerService.class));}catch(RuntimeException error){try(BridgeStore store=new BridgeStore(context)){store.status("Open PRIME SMS Bridge to restart the listening notification.");}}}
  public static void stop(Context context){context.stopService(new Intent(context,ListenerService.class));}
  public void onCreate(){super.onCreate();NotificationManager manager=getSystemService(NotificationManager.class);manager.createNotificationChannel(new NotificationChannel(CHANNEL,"Payment SMS listener",NotificationManager.IMPORTANCE_LOW));manager.createNotificationChannel(new NotificationChannel(ALERT_CHANNEL,"PRIME Admin alerts",NotificationManager.IMPORTANCE_HIGH));}
  public int onStartCommand(Intent intent,int flags,int startId){
    try(BridgeStore store=new BridgeStore(this)){if(!store.enabled()&&!store.prefs().getBoolean("adminAlertsEnabled",false)){stopSelf();return START_NOT_STICKY;}}
    PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    PendingIntent pause=PendingIntent.getService(this,1,new Intent(this,ListenerService.class).setAction("pause"),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    if(intent!=null&&"pause".equals(intent.getAction())){releaseMonitorWakeLock();try(BridgeStore store=new BridgeStore(this)){store.prefs().edit().putBoolean("enabled",false).putBoolean("adminAlertsEnabled",false).commit();store.status("Background monitor paused from notification.");}stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();return START_NOT_STICKY;}
    if(intent!=null&&"acquire-wakelock".equals(intent.getAction()))acquireMonitorWakeLock();
    if(intent!=null&&"release-wakelock".equals(intent.getAction()))releaseMonitorWakeLock();
    PendingIntent wake=PendingIntent.getService(this,2,new Intent(this,ListenerService.class).setAction(wakeLockEnabled?"release-wakelock":"acquire-wakelock"),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    Notification notification=new Notification.Builder(this,CHANNEL).setSmallIcon(R.drawable.ic_stat_prime).setLargeIcon(android.graphics.BitmapFactory.decodeResource(getResources(),R.mipmap.ic_launcher_foreground)).setContentTitle("PRIME™ Background Monitor Active").setContentText("Admin Alerts | Payment SMS Forwarding").setSubText(wakeLockEnabled?"Wakelock Acquired · Increased Battery Usage":null).setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_SERVICE).setVisibility(Notification.VISIBILITY_PRIVATE).addAction(new Notification.Action.Builder(null,"Stop Monitor",pause).build()).addAction(new Notification.Action.Builder(null,wakeLockEnabled?"Release Wakelock":"Acquire Wakelock",wake).build()).build();
    if(Build.VERSION.SDK_INT>=34)startForeground(946002,notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);else startForeground(946002,notification);
    handler.removeCallbacks(alertPoller);handler.post(alertPoller);
    return START_STICKY;
  }
  private void pollAdminAlerts(){new Thread(()->{try(BridgeStore store=new BridgeStore(this)){
    if(!store.prefs().getBoolean("adminAlertsEnabled",false))return;
    String session=SecureAdminAuthPlugin.readStoredSession(this);if(session.isEmpty())return;
    long since=store.prefs().getLong("lastAdminAlertAt",0L);BridgeNetwork.Reply reply=BridgeNetwork.notifications(since,store.prefs().getString("lastAdminAlertId",""),session);if(reply.status==401){store.status("Admin session expired. Open Admin to sign in again.");return;}if(reply.status!=200)return;
    JSONArray events=reply.data.optJSONArray("data");if(events==null)return;long newest=since;String newestId=store.prefs().getString("lastAdminAlertId","");
    for(int i=0;i<events.length();i++){JSONObject event=events.optJSONObject(i);if(event==null)continue;long created=event.optLong("createdAt",0L);if(created>=newest){newest=created;newestId=event.optString("id","");}String title=event.optString("title","PRIME Admin update");String body=event.optString("body","New activity requires review.");int id=Math.abs(event.optString("id",String.valueOf(created)).hashCode());if(id==0)id=946003;PendingIntent open=PendingIntent.getActivity(this,id,new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);Notification alert=new Notification.Builder(this,ALERT_CHANNEL).setSmallIcon(android.R.drawable.stat_notify_more).setContentTitle(title).setContentText(body).setContentIntent(open).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE).setCategory(Notification.CATEGORY_EVENT).setPriority(Notification.PRIORITY_HIGH).build();getSystemService(NotificationManager.class).notify(id,alert);}
    if(events.length()>0)store.prefs().edit().putLong("lastAdminAlertAt",newest).putString("lastAdminAlertId",newestId).commit();
  }catch(Exception ignored){}}
  ,"prime-admin-alert-poll").start();}
  private void acquireMonitorWakeLock(){
    if(wakeLockEnabled)return;
    PowerManager manager=getSystemService(PowerManager.class);
    monitorWakeLock=manager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"PRIME:AdminMonitor");
    monitorWakeLock.setReferenceCounted(false);
    wakeLockEnabled=true;
    handler.post(wakeLockRenewer);
  }
  private void releaseMonitorWakeLock(){
    wakeLockEnabled=false;
    handler.removeCallbacks(wakeLockRenewer);
    if(monitorWakeLock!=null&&monitorWakeLock.isHeld())monitorWakeLock.release();
    monitorWakeLock=null;
  }
  public void onDestroy(){handler.removeCallbacks(alertPoller);releaseMonitorWakeLock();super.onDestroy();}
  public IBinder onBind(Intent intent){return null;}
}
