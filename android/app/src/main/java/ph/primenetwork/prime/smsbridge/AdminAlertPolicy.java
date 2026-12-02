package ph.primenetwork.prime.smsbridge;

/** Shared notification policy; persistent seen signatures are owned by ListenerService. */
public final class AdminAlertPolicy {
  private AdminAlertPolicy() {}
  public static boolean recent(long created, long now) { return created >= now - 600000L && created <= now + 60000L; }
  public static boolean changed(String seen, String current) { return !current.equals(seen); }
  public static boolean quiet(long lastAlert, long now) { return now - lastAlert < 300000L; }
  public static int notificationId(String entity) {
    int id=entity.hashCode()&0x7fffffff;
    return id==0||id==946002?946003:id;
  }
}
