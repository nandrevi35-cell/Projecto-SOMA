package site.bancasoma.updater

import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest

internal object UpdatePolicy {
  fun metadata(hash: String, size: Long, version: Long) {
    require(hash.matches(Regex("[a-f0-9]{64}")) && size in 1..250_000_000 && version > 0) { "Información de actualización no válida." }
  }
  fun identity(packageName: String, installedName: String, version: Long, expectedVersion: Long, installedVersion: Long, signers: Set<String>, installedSigners: Set<String>) {
    require(packageName == installedName && version == expectedVersion && version > installedVersion) { "La actualización no corresponde a esta aplicación." }
    require(signers.isNotEmpty() && signers == installedSigners) { "La firma de la actualización no corresponde a SOMA." }
  }
  fun copyVerified(input: InputStream, output: OutputStream, size: Long, hash: String, cancelled: () -> Boolean, progress: (Long) -> Unit) {
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(64 * 1024)
    var count = 0L
    while (true) {
      check(!cancelled()) { "Descarga cancelada." }
      val read = input.read(buffer)
      if (read < 0) break
      count += read
      check(count <= size) { "El tamaño de la actualización no coincide." }
      digest.update(buffer, 0, read)
      output.write(buffer, 0, read)
      progress(count)
    }
    check(count == size && digest.digest().joinToString("") { "%02x".format(it) } == hash) { "La actualización no superó la verificación. Intenta descargarla de nuevo." }
  }
}
