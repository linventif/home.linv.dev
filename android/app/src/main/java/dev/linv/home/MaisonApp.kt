package dev.linv.home

import android.app.Application

class MaisonApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Hub.load(this)
    }
}
