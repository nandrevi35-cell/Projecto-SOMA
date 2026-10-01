package site.bancasoma.updater

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream

class UpdatePolicyTest {
  private val data = "signed apk fixture".toByteArray()
  private val hash = "e248e26388ee8bf300897ccde3c9d6e7563c7b86cdb3da93d4e51d09ed329927"
  private fun copy(size: Long = data.size.toLong(), expected: String = hash, cancel: Boolean = false): ByteArray {
    val output = ByteArrayOutputStream()
    UpdatePolicy.copyVerified(ByteArrayInputStream(data), output, size, expected, { cancel }, {})
    return output.toByteArray()
  }
  @Test fun exactVerifiedDownload() { assertArrayEquals(data, copy()) }
  @Test(expected = IllegalStateException::class) fun rejectsWrongDigest() { copy(expected = "0".repeat(64)) }
  @Test(expected = IllegalStateException::class) fun rejectsTruncatedDownload() { copy(size = data.size.toLong() + 1) }
  @Test(expected = IllegalStateException::class) fun rejectsOversizedDownload() { copy(size = 1) }
  @Test(expected = IllegalStateException::class) fun cancelsDownload() { copy(cancel = true) }
  @Test(expected = IllegalArgumentException::class) fun rejectsPathTraversal() { UpdatePolicy.metadata("../../outside", 100, 2) }
  @Test(expected = IllegalArgumentException::class) fun limitsStorageConsumption() { UpdatePolicy.metadata(hash, 250_000_001, 2) }
  @Test fun acceptsSameApplicationNewVersionAndSigner() { UpdatePolicy.identity("soma", "soma", 6, 6, 5, setOf("signer"), setOf("signer")) }
  @Test(expected = IllegalArgumentException::class) fun rejectsOtherPackage() { UpdatePolicy.identity("other", "soma", 6, 6, 5, setOf("signer"), setOf("signer")) }
  @Test(expected = IllegalArgumentException::class) fun rejectsOtherSigner() { UpdatePolicy.identity("soma", "soma", 6, 6, 5, setOf("wrong"), setOf("signer")) }
  @Test(expected = IllegalArgumentException::class) fun rejectsDowngrade() { UpdatePolicy.identity("soma", "soma", 4, 4, 5, setOf("signer"), setOf("signer")) }
  @Test(expected = IllegalArgumentException::class) fun rejectsManifestVersionMismatch() { UpdatePolicy.identity("soma", "soma", 7, 6, 5, setOf("signer"), setOf("signer")) }
}
