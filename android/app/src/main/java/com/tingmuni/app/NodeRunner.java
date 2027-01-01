package com.tingmuni.app;

public final class NodeRunner {
    static {
        System.loadLibrary("node");
        System.loadLibrary("tingmuni");
    }

    private NodeRunner() {}

    public static native int startNode(String[] args);
}
