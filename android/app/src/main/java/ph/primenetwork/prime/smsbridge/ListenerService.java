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
  private final java.util.concurrent.atomic.AtomicBoolean polling=new java.util.concurrent.atomic.AtomicBoolean(false);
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
  private void pollAdminAlerts(){
    if(!polling.compareAndSet(false,true))return;
    new Thread(()->{try(BridgeStore store=new BridgeStore(this)){
      if(!store.prefs().getBoolean("adminAlertsEnabled",false))return;
      String session=SecureAdminAuthPlugin.readStoredSession(this);if(session.isEmpty())return;
      NotificationManager manager=getSystemService(NotificationManager.class);
      // Preserve the cursor while Android prevents this channel from posting.
      if(!manager.areNotificationsEnabled())return;
      if(Build.VERSION.SDK_INT>=26){
        NotificationChannel channel=manager.getNotificationChannel(ALERT_CHANNEL);
        if(channel==null||channel.getImportance()==NotificationManager.IMPORTANCE_NONE)return;
      }
      if(!store.prefs().getBoolean("adminAlertPolicyV2",false)){
        // Remove the old repeated order alerts, keeping the monitor notification.
        for(android.service.notification.StatusBarNotification active:manager.getActiveNotifications())if(ALERT_CHANNEL.equals(active.getNotification().getChannelId()))manager.cancel(active.getId());
        store.prefs().edit().putBoolean("adminAlertPolicyV2",true).commit();
      }
      long since=store.prefs().getLong("lastAdminAlertAt",0L);
      String after=store.prefs().getString("lastAdminAlertId","");
      BridgeNetwork.Reply reply=BridgeNetwork.notifications(since,after,session);
      if(reply.status==401){store.status("Admin session expired. Open Admin to sign in again.");return;}if(reply.status!=200)return;
      JSONArray events=reply.data.optJSONArray("data");if(events==null)return;
      long newest=since;String newestId=after;
      java.util.LinkedHashMap<String,JSONObject> latest=new java.util.LinkedHashMap<>();
      for(int i=0;i<events.length();i++){
        JSONObject event=events.optJSONObject(i);if(event==null)continue;
        long created=event.optLong("createdAt",0L);String eventId=event.optString("id","");
        if(created>newest||(created==newest&&eventId.compareTo(newestId)>0)){newest=created;newestId=eventId;}
        if(!AdminAlertPolicy.recent(created,System.currentTimeMillis())||eventId.isEmpty())continue;
        String key=event.optString("kind","order")+":"+event.optString("entityId",eventId);
        latest.put(key,event);
      }
      for(java.util.Map.Entry<String,JSONObject> entry:latest.entrySet()){
        String key=entry.getKey();JSONObject event=entry.getValue();
        String title=event.optString("title","PRIME Admin update"),body=event.optString("body","Open Admin to view the update.");
        String signature=title+"\n"+body,seenKey="admin-alert-seen:"+key;
        if(!AdminAlertPolicy.changed(store.prefs().getString(seenKey,""),signature))continue;
        long now=System.currentTimeMillis(),last=store.prefs().getLong(seenKey+":at",0L);
        int id=AdminAlertPolicy.notificationId(key);
        PendingIntent open=PendingIntent.getActivity(this,id,new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder builder=new Notification.Builder(this,ALERT_CHANNEL).setSmallIcon(R.drawable.ic_stat_prime).setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body)).setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true).setGroup("prime-admin-updates").setVisibility(Notification.VISIBILITY_PRIVATE).setCategory(Notification.CATEGORY_EVENT);
        if(AdminAlertPolicy.quiet(last,now))builder.setGroupAlertBehavior(Notification.GROUP_ALERT_SUMMARY);
        manager.notify(id,builder.build());
        if(!store.prefs().edit().putString(seenKey,signature).putLong(seenKey+":at",now).commit())return;
      }
      if(events.length()>0)store.prefs().edit().putLong("lastAdminAlertAt",newest).putString("lastAdminAlertId",newestId).commit();
    }catch(Exception ignored){}finally{polling.set(false);}},"prime-admin-alert-poll").start();
  }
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
