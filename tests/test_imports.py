def test_nexus_module_imports() -> None:
    from inkwell.nexus import NexusClient, NexusReceipt

    assert NexusClient is not None
    assert NexusReceipt is not None
