package com.stridelens.app

import android.app.Activity
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.BufferedReader
import java.io.InputStreamReader
import java.nio.charset.StandardCharsets
import java.util.concurrent.Executors

@CapacitorPlugin(name = "FolderPicker")
class FolderPickerPlugin : Plugin() {

    private val executor = Executors.newSingleThreadExecutor()

    @PluginMethod
    fun pickSamsungFolder(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val initialUri = DocumentsContract.buildDocumentUri(
                    "com.android.externalstorage.documents",
                    "primary:Download/Samsung Health"
                )
                putExtra(DocumentsContract.EXTRA_INITIAL_URI, initialUri)
            }
        }
        startActivityForResult(call, intent, "handleFolderPicked")
    }

    @ActivityCallback
    fun handleFolderPicked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(JSObject().put("cancelled", true))
            return
        }
        val treeUri = result.data?.data
        if (treeUri == null) {
            call.resolve(JSObject().put("cancelled", true))
            return
        }

        executor.execute {
            try {
                val resolver = context.contentResolver
                val rootDocId = DocumentsContract.getTreeDocumentId(treeUri)
                val folderName = rootDocId.substringAfterLast('/').ifBlank { "Samsung Health Export" }
                val entries = JSArray()

                val exerciseCsvRegex = Regex("""exercise\.\d+\.csv$""", RegexOption.IGNORE_CASE)

                fun walk(parentDocId: String, relPath: String, depth: Int) {
                    if (depth > 5) return
                    val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
                    val projection = arrayOf(
                        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                        DocumentsContract.Document.COLUMN_MIME_TYPE
                    )
                    var cursor: Cursor? = null
                    try {
                        cursor = resolver.query(childrenUri, projection, null, null, null)
                        if (cursor == null) return
                        val idxId = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
                        val idxName = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                        val idxMime = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_MIME_TYPE)

                        while (cursor.moveToNext()) {
                            val docId = cursor.getString(idxId) ?: continue
                            val name = cursor.getString(idxName) ?: continue
                            val mime = cursor.getString(idxMime) ?: ""
                            val nextPath = if (relPath.isEmpty()) name else "$relPath/$name"

                            if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                                // Skip unrelated Samsung Health subdirs (sleep, steps, etc.) inside jsons/
                                val lowerName = name.lowercase()
                                val lowerRel = relPath.lowercase()
                                if (lowerRel == "jsons" && !lowerName.contains("exercise")) {
                                    continue
                                }
                                walk(docId, nextPath, depth + 1)
                            } else {
                                val isExerciseCsv = exerciseCsvRegex.containsMatchIn(name)
                                val isExerciseJson = name.endsWith(".json", ignoreCase = true) &&
                                    (nextPath.lowercase().contains("exercise") || depth <= 1)
                                if (isExerciseCsv || isExerciseJson) {
                                    val docUri: Uri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
                                    val text = resolver.openInputStream(docUri)?.use { stream ->
                                        BufferedReader(InputStreamReader(stream, StandardCharsets.UTF_8)).readText()
                                    } ?: continue
                                    entries.put(
                                        JSObject()
                                            .put("name", nextPath)
                                            .put("text", text)
                                    )
                                }
                            }
                        }
                    } finally {
                        cursor?.close()
                    }
                }

                walk(rootDocId, "", 0)

                val ret = JSObject()
                    .put("cancelled", false)
                    .put("folderName", folderName)
                    .put("entries", entries)
                call.resolve(ret)
            } catch (e: Exception) {
                call.reject("Could not read Samsung Health folder: ${e.message}", e)
            }
        }
    }
}
