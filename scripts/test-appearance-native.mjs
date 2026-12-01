import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
// Compile the actual plugin against a small Android contract fixture. Android 36
// deliberately ignores legacy color setters here, reproducing the screenshot bug.
const directory=mkdtempSync(join(tmpdir(),'prime-native-appearance-'));
const files={
 'android/content/res/Configuration.java':`package android.content.res;public class Configuration{public static final int UI_MODE_NIGHT_MASK=48,UI_MODE_NIGHT_YES=32;public int uiMode;}`,
 'android/content/res/Resources.java':`package android.content.res;public class Resources{public final Configuration configuration=new Configuration();public Configuration getConfiguration(){return configuration;}}`,
 'android/content/Context.java':`package android.content;public class Context{public final android.content.res.Resources resources=new android.content.res.Resources();public android.content.res.Resources getResources(){return resources;}}`,
 'android/graphics/Color.java':`package android.graphics;public class Color{public static int parseColor(String color){return (int)(0xff000000L|Long.parseLong(color.substring(1),16));}}`,
 'android/graphics/drawable/ColorDrawable.java':`package android.graphics.drawable;public class ColorDrawable{public final int color;public ColorDrawable(int value){color=value;}}`,
 'android/os/Build.java':`package android.os;public class Build{public static class VERSION{public static int SDK_INT=36;}}`,
 'android/view/View.java':`package android.view;public class View{public int color;public final java.util.List<Runnable> posted=new java.util.ArrayList<>();public void setBackgroundColor(int value){color=value;}public boolean post(Runnable task){posted.add(task);return true;}public void flush(){var tasks=new java.util.ArrayList<>(posted);posted.clear();tasks.forEach(Runnable::run);}}`,
 'android/view/Window.java':`package android.view;public class Window{public final View decor=new View();public final androidx.core.view.WindowInsetsControllerCompat controller=new androidx.core.view.WindowInsetsControllerCompat();public int legacyCalls,statusColor,navigationColor,backgroundColor;public boolean statusContrast=true,navigationContrast=true;public View getDecorView(){return decor;}public void setBackgroundDrawable(android.graphics.drawable.ColorDrawable value){backgroundColor=value.color;}public void setStatusBarColor(int value){legacyCalls++;if(android.os.Build.VERSION.SDK_INT<35)statusColor=value;}public void setNavigationBarColor(int value){legacyCalls++;if(android.os.Build.VERSION.SDK_INT<35)navigationColor=value;}public void setStatusBarContrastEnforced(boolean value){statusContrast=value;}public void setNavigationBarContrastEnforced(boolean value){navigationContrast=value;}}`,
 'android/app/Activity.java':`package android.app;public class Activity extends android.content.Context{public final android.view.Window window=new android.view.Window();public android.view.Window getWindow(){return window;}public void runOnUiThread(Runnable task){task.run();}}`,
 'androidx/core/view/WindowInsetsControllerCompat.java':`package androidx.core.view;public class WindowInsetsControllerCompat{public boolean lightStatus=true,lightNavigation=true;public void setAppearanceLightStatusBars(boolean value){lightStatus=value;}public void setAppearanceLightNavigationBars(boolean value){lightNavigation=value;}}`,
 'androidx/core/view/WindowCompat.java':`package androidx.core.view;public class WindowCompat{public static WindowInsetsControllerCompat getInsetsController(android.view.Window window,android.view.View decor){return window.controller;}}`,
 'com/getcapacitor/JSObject.java':`package com.getcapacitor;public class JSObject extends java.util.HashMap<String,Object>{}`,
 'com/getcapacitor/PluginCall.java':`package com.getcapacitor;public class PluginCall{private final String background;private final boolean dark;public boolean resolved,rejected;public JSObject result;public PluginCall(String value,boolean mode){background=value;dark=mode;}public String getString(String key,String fallback){return background==null?fallback:background;}public Boolean getBoolean(String key,boolean fallback){return dark;}public void resolve(){resolved=true;}public void resolve(JSObject value){resolved=true;result=value;}public void reject(String message){rejected=true;}}`,
 'com/getcapacitor/Bridge.java':`package com.getcapacitor;public class Bridge{public final android.view.View webView=new android.view.View();public android.view.View getWebView(){return webView;}}`,
 'com/getcapacitor/Plugin.java':`package com.getcapacitor;public class Plugin{private final android.app.Activity activity=new android.app.Activity();private final Bridge bridge=new Bridge();public int notifications;protected android.app.Activity getActivity(){return activity;}protected android.content.Context getContext(){return activity;}protected Bridge getBridge(){return bridge;}protected void notifyListeners(String event,JSObject value){notifications++;}protected void handleOnResume(){}protected void handleOnConfigurationChanged(android.content.res.Configuration configuration){}}`,
 'com/getcapacitor/PluginMethod.java':`package com.getcapacitor;public @interface PluginMethod{}`,
 'com/getcapacitor/annotation/CapacitorPlugin.java':`package com.getcapacitor.annotation;public @interface CapacitorPlugin{String name();}`,
 'ph/primenetwork/prime/AppearanceHarness.java':`package ph.primenetwork.prime;
import com.getcapacitor.PluginCall;import android.graphics.Color;
public class AppearanceHarness extends AppearancePlugin{
 private static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
 public static void main(String[] args){
  AppearanceHarness plugin=new AppearanceHarness();var window=plugin.getActivity().getWindow();int dark=Color.parseColor("#17222e");
  PluginCall call=new PluginCall("#17222e",true);plugin.setChrome(call);
  check(call.resolved,"valid theme resolves");check(window.legacyCalls==0,"API 36 must not rely on ignored setters");check(window.decor.color==dark&&window.backgroundColor==dark&&plugin.getBridge().getWebView().color==dark,"paint all transparent-bar backing surfaces");check(!window.controller.lightStatus&&!window.controller.lightNavigation,"dark surfaces need light icons");check(!window.statusContrast&&!window.navigationContrast,"remove system contrast scrims");
  window.decor.setBackgroundColor(Color.parseColor("#ffffff"));window.controller.lightStatus=true;window.controller.lightNavigation=true;
  plugin.handleOnResume();plugin.handleOnConfigurationChanged(new android.content.res.Configuration());check(window.decor.posted.size()==2,"restore after core lifecycle callbacks");window.decor.flush();check(window.decor.color==dark&&!window.controller.lightStatus&&!window.controller.lightNavigation,"resume/config cannot restore a white bar");check(plugin.notifications==2,"retain system-theme notifications");
  PluginCall invalid=new PluginCall("#invalid",false);plugin.setChrome(invalid);check(invalid.rejected&&window.decor.color==dark,"invalid input cannot change chrome");
  PluginCall light=new PluginCall("#ffffff",false);plugin.setChrome(light);check(window.decor.color==Color.parseColor("#ffffff")&&window.controller.lightStatus&&window.controller.lightNavigation,"manual Light reverses background and icons");
  android.os.Build.VERSION.SDK_INT=28;plugin.setChrome(new PluginCall("#17222e",true));check(window.legacyCalls==2&&window.statusColor==dark&&window.navigationColor==dark,"older Android keeps working setters");
  plugin.getContext().getResources().getConfiguration().uiMode=32;PluginCall system=new PluginCall(null,false);plugin.getSystemTheme(system);check(Boolean.TRUE.equals(system.result.get("dark")),"real system theme remains independent of manual preference");
  System.out.println("PASS: Android 36 transparent backing surfaces, icon polarity, contrast scrims, lifecycle reset, invalid input, Light reversal and legacy Android.");
 }
}`,
};
try{
 const paths=Object.entries(files).map(([name,text])=>{const path=join(directory,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text);return path;});
 const compiled=spawnSync('javac',['-d',join(directory,'classes'),...paths,'android/app/src/main/java/ph/primenetwork/prime/AppearancePlugin.java'],{encoding:'utf8'});assert.equal(compiled.status,0,compiled.stderr||compiled.error?.message);
 const run=spawnSync('java',['-cp',join(directory,'classes'),'ph.primenetwork.prime.AppearanceHarness'],{encoding:'utf8'});assert.equal(run.status,0,run.stderr||run.error?.message);process.stdout.write(run.stdout);
}finally{rmSync(directory,{recursive:true,force:true});}
