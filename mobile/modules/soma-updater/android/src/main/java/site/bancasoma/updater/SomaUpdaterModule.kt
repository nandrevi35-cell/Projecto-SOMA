package site.bancasoma.updater

import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean

class SomaUpdaterModule : Module() {
  private val downloading = AtomicBoolean(false)
  private val cancelled = AtomicBoolean(false)
  private val context get() = requireNotNull(appContext.reactContext)
  private fun file(hash: String) = File(context.cacheDir, "soma-updates/$hash.apk")
  private fun version(info: PackageInfo) = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
  @Suppress("DEPRECATION")
  private fun signers(info: PackageInfo): Set<String> =
    (if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures)
      ?.map { it.toCharsString() }?.toSet() ?: emptySet()
  @Suppress("DEPRECATION")
  private fun identity(apk: File, expected: Long) {
    val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
    val incoming = requireNotNull(context.packageManager.getPackageArchiveInfo(apk.path, flags)) { "No se pudo verificar el APK." }
    val installed = context.packageManager.getPackageInfo(context.packageName, flags)
    UpdatePolicy.identity(incoming.packageName, installed.packageName, version(incoming), expected, version(installed), signers(incoming), signers(installed))
  }
  private fun verify(apk: File, hash: String, size: Long, code: Long) {
    apk.inputStream().use { UpdatePolicy.copyVerified(it, object : OutputStream() { override fun write(b: Int) {} override fun write(b: ByteArray, off: Int, len: Int) {} }, size, hash, { false }, {}) }
    identity(apk, code)
  }
  override fun definition() = ModuleDefinition {
    Name("SomaUpdater")
    Events("progress")
    Function("cancel") { cancelled.set(true) }
    AsyncFunction("canInstall") { Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls() }
    AsyncFunction("allowInstall") {
      if (Build.VERSION.SDK_INT >= 26) context.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
    AsyncFunction("download") { hash: String, size: Long, code: Long ->
      UpdatePolicy.metadata(hash, size, code)
      check(downloading.compareAndSet(false, true)) { "Ya hay una descarga en curso." }
      cancelled.set(false)
      val apk = file(hash)
      val partial = File(apk.path + ".part")
      var connection: HttpURLConnection? = null
      try {
        apk.parentFile!!.mkdirs()
        if (apk.exists()) {
          try { verify(apk, hash, size, code); return@AsyncFunction true } catch (_: Exception) { apk.delete() }
        }
        check(context.cacheDir.usableSpace > size + 10_000_000) { "No hay espacio suficiente para descargar la actualización." }
        connection = URL("https://bancasoma.online/api/mobile-release/$hash").openConnection() as HttpURLConnection
        connection.instanceFollowRedirects = false
        connection.connectTimeout = 20_000
        connection.readTimeout = 30_000
        check(connection.responseCode == 200) { "No se pudo descargar la actualización. Revisa tu conexión." }
        var lastProgress = -1
        connection.inputStream.use { input -> partial.outputStream().use { output ->
          UpdatePolicy.copyVerified(input, output, size, hash, { cancelled.get() }) { count ->
            val percent = (count * 100 / size).toInt()
            if (percent != lastProgress) { lastProgress = percent; sendEvent("progress", mapOf("hash" to hash, "bytes" to count, "total" to size)) }
          }
        } }
        identity(partial, code)
        check(partial.renameTo(apk)) { "No se pudo guardar la actualización." }
        // Keep only completed updates for this application; never touch user data.
        apk.parentFile?.listFiles()?.filter { it != apk && it.extension == "apk" }?.forEach { it.delete() }
        true
      } finally { connection?.disconnect(); partial.delete(); downloading.set(false) }
    }
    AsyncFunction("install") { hash: String, size: Long, code: Long ->
      UpdatePolicy.metadata(hash, size, code)
      check(Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls()) { "Permite a SOMA instalar actualizaciones y vuelve a intentarlo." }
      val apk = file(hash)
      verify(apk, hash, size, code)
      val uri = FileProvider.getUriForFile(context, "${context.packageName}.soma.updater", apk)
      context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION))
    }
  }
}
