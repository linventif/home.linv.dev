package dev.linv.home

import android.content.Context
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

object Scanner {
    suspend fun read(context: Context): String? = suspendCancellableCoroutine { answer ->
        val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).enableAutoZoom().build()
        GmsBarcodeScanning.getClient(context, options).startScan()
            .addOnSuccessListener { answer.resume(it.rawValue) }
            .addOnCanceledListener { answer.resume(null) }
            .addOnFailureListener { answer.resumeWithException(IllegalStateException(context.getString(R.string.scan_failed), it)) }
    }
}
